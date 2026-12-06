"""Start and download a calendar-year PDF without holding an HTTP request open."""

import logging
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from hashlib import sha256
from pathlib import Path
from threading import BoundedSemaphore
from uuid import uuid4

from django.conf import settings
from django.core.cache import cache
from django.db import connections
from django.http import FileResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.views import APIView

from office.book_pdf import BOOK_NAMES, DAILY_OFFICES, build_book

logger = logging.getLogger(__name__)
RETENTION_SECONDS = 3600
_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="office-book")
_slot = BoundedSemaphore(1)


class BookRequest(serializers.Serializer):
    kind = serializers.ChoiceField(choices=BOOK_NAMES, default="office")
    scope = serializers.ChoiceField(choices=("all", "morning_evening"), default="all")
    start = serializers.DateField()
    settings = serializers.DictField(child=serializers.CharField(max_length=256), default=dict)
    collects = serializers.DictField(child=serializers.ListField(child=serializers.UUIDField()), default=dict)
    readings = serializers.DictField(child=serializers.CharField(max_length=32), default=dict)

    def validate_start(self, value):
        # The client supplies its local date, which can differ from UTC at midnight.
        today = timezone.now().date()
        local_dates = {today + timedelta(days=offset) for offset in (-1, 0, 1)}
        if value not in local_dates and value not in {date(day.year, 1, 1) for day in local_dates}:
            raise serializers.ValidationError("Choose the current calendar year or start from today.")
        return value


def status_key(ticket):
    return f"office-book:{ticket}"


def book_directory():
    project = sha256(str(settings.BASE_DIR).encode()).hexdigest()[:16]
    return Path(tempfile.gettempdir()) / f"dailyoffice-books-{project}"


def run_book(ticket, options):
    directory = book_directory()
    partial = directory / f"{ticket}.part"
    final = directory / f"{ticket}.pdf"
    start = options["start"]
    end = date(start.year, 12, 31)
    job = {"state": "building", "days": (end - start).days + 1, "done": 0}

    def report(done):
        connections.close_all()
        job["done"] = done
        # A full-year build doesn't need a network cache write for every day.
        if done % 5 == 0 or done == job["days"]:
            cache.set(status_key(ticket), job, RETENTION_SECONDS)

    try:
        directory.mkdir(mode=0o700, exist_ok=True)
        cutoff = time.time() - RETENTION_SECONDS
        for old in directory.iterdir():
            try:
                if old.suffix in {".pdf", ".part"} and old.stat().st_mtime < cutoff:
                    old.unlink(missing_ok=True)
            except FileNotFoundError:
                pass
        collects = {
            key: ",".join(map(str, values)) for key, values in options["collects"].items() if key in DAILY_OFFICES
        }
        with partial.open("wb") as target:
            build_book(
                target,
                start,
                end,
                options["kind"],
                options["scope"],
                options["settings"],
                collects,
                options["readings"],
                report,
            )
        partial.replace(final)
        filename = f"{BOOK_NAMES[options['kind']].lower().replace(' ', '-')}-{start.year}.pdf"
        cache.set(status_key(ticket), {**job, "state": "ready", "filename": filename}, RETENTION_SECONDS)
    except Exception:
        logger.exception("Office book generation failed")
        cache.set(status_key(ticket), {"state": "failed"}, RETENTION_SECONDS)
    finally:
        try:
            partial.unlink(missing_ok=True)
            connections.close_all()
        finally:
            _slot.release()


class BookAPIView(APIView):
    permission_classes = [AllowAny]
    renderer_classes = [JSONRenderer]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


class BookExportView(BookAPIView):
    def post(self, request):
        form = BookRequest(data=request.data)
        form.is_valid(raise_exception=True)
        if not _slot.acquire(blocking=False):
            return Response(
                {"detail": "The book exporter is busy. Please try again in a few minutes."},
                status=503,
            )
        ticket = uuid4()
        start = form.validated_data["start"]
        days = (date(start.year, 12, 31) - start).days + 1
        try:
            cache.set(status_key(ticket), {"state": "building", "days": days, "done": 0}, RETENTION_SECONDS)
            _worker.submit(run_book, ticket, form.validated_data)
        except Exception:
            _slot.release()
            raise
        return Response({"ticket": str(ticket), "days": days}, status=202)


class BookStatusView(BookAPIView):
    # The random ticket grants access to this export for its lifetime.
    def get(self, request, ticket, download=False):
        job = cache.get(status_key(ticket))
        if job is None:
            raise NotFound("This export has expired. Generate a new book to download it.")
        if not download:
            return Response(job)
        if job["state"] != "ready":
            raise NotFound("This book is not ready to download.")
        try:
            file = (book_directory() / f"{ticket}.pdf").open("rb")
        except FileNotFoundError:
            raise NotFound("This export has expired. Generate a new book to download it.")
        return FileResponse(file, as_attachment=True, filename=job["filename"], content_type="application/pdf")
