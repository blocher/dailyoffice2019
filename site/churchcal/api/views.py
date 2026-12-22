import datetime
import os

from dateutil.relativedelta import relativedelta
from django.conf import settings
from django.core.cache import cache
from django.http import FileResponse
from django.utils import timezone
from mutagen.mp3 import MP3
from rest_framework.renderers import BaseRenderer, JSONRenderer
from rest_framework.response import Response
from rest_framework.views import APIView

from churchcal.audio_streaming import audio_file_response
from churchcal.api.permissions import ReadOnly
from churchcal.api.serializer import DaySerializer
from churchcal.calculations import (
    CalendarYear,
    ChurchYear,
    alternates_near,
    church_year_from,
    get_calendar_date,
)
from churchcal.calendar_feeds import (
    ChurchCalendarFeedService,
    get_calendar_feed_filename,
    get_feed_scope_label,
)
from website import settings as site_settings


class CalendarFeedRenderer(BaseRenderer):
    media_type = "text/calendar"
    format = "ics"
    charset = "utf-8"

    def render(self, data, accepted_media_type=None, renderer_context=None):
        if data is None:
            return b""
        if isinstance(data, bytes):
            return data
        return str(data).encode(self.charset)


def get_calendar_year(year, calendar):
    year = int(year)
    first_year = year - 1
    second_year = year
    print(calendar)
    first_church_year = cache.get(f"{first_year}_{calendar}") if site_settings.USE_CALENDAR_CACHE else None
    if not first_church_year:
        first_church_year = ChurchYear(first_year, calendar)
        cache.set(f"{first_year}_{calendar}", first_church_year, 60 * 60 * 12)
    second_church_year = cache.get(f"{second_year}_{calendar}") if site_settings.USE_CALENDAR_CACHE else None
    if not second_church_year:
        second_church_year = ChurchYear(second_year, calendar)
    cache.set(f"{second_year}_{calendar}", second_church_year, 60 * 60 * 12)
    return CalendarYear(year, first_church_year, second_church_year)


class DayView(APIView):
    permission_classes = [ReadOnly]

    def get(self, request, year, month, day):
        try:
            date = timezone.now().replace(year=year, month=month, day=day)
        except ValueError:
            return Response(status=404)
        alternates = alternates_near(request.GET.get("alternates"), date.date())
        calendar_date = get_calendar_date(date, alternates)
        calendar_date.keep_one_feast()
        serializer = DaySerializer(calendar_date)
        return Response(serializer.data)


class MonthView(APIView):
    permission_classes = [ReadOnly]

    def get(self, request, year, month):
        calendar = request.GET.get("calendar", "ACNA_BCP2019")
        try:
            first = datetime.date(year, month, 1)
        except ValueError:
            return Response([])
        alternates = alternates_near(request.GET.get("alternates"), first, first + relativedelta(months=1, days=-1))
        if alternates and calendar == "ACNA_BCP2019":
            church_years = [church_year_from(start, alternates) for start in (year - 1, year)]
            calendar_year = CalendarYear(year, *church_years)
        else:
            calendar_year = get_calendar_year(year, calendar)
        days = [date for date in calendar_year if date.date.month == month and date.date.year == year]
        for day in days:
            day.keep_one_feast()
        serializer = DaySerializer(days, many=True)
        return Response(serializer.data)


class YearView(APIView):
    permission_classes = [ReadOnly]

    def get(self, request, year):
        calendar = request.GET.get("calendar", "ACNA_BCP2019")
        church_year = cache.get(f"{year}_{calendar}") if site_settings.USE_CALENDAR_CACHE else None
        if not church_year:
            church_year = ChurchYear(year, calendar)
            cache.set(f"{year}_{calendar}", church_year, 60 * 60 * 12)
        serializer = DaySerializer([date for date in church_year], many=True)
        return Response(serializer.data)


class CalendarFeedView(APIView):
    permission_classes = [ReadOnly]
    renderer_classes = [CalendarFeedRenderer, JSONRenderer]

    def get(self, request, scope, canceled=False):
        try:
            feed_path = ChurchCalendarFeedService.get_feed_path(scope, canceled=canceled)
            get_feed_scope_label(scope)
        except ValueError:
            return Response(status=404)

        response = FileResponse(open(feed_path, "rb"), content_type="text/calendar; charset=utf-8")
        disposition = "attachment" if request.GET.get("download") == "1" else "inline"
        response["Content-Disposition"] = (
            f'{disposition}; filename="{get_calendar_feed_filename(scope, canceled=canceled)}"'
        )
        return response


class AudioTrackView(APIView):
    permission_classes = [ReadOnly]

    def get(self, request, *args, **kwargs):
        filename = kwargs["track"]
        response = audio_file_response(
            settings.MEDIA_ROOT,
            filename,
            range_header=request.META.get("HTTP_RANGE", ""),
            if_range=request.META.get("HTTP_IF_RANGE", ""),
        )
        if response.status_code not in (200, 206):
            return response

        try:
            audio = MP3(os.path.join(settings.MEDIA_ROOT, filename))
            duration = int(audio.info.length)
        except Exception:
            duration = "Unknown"

        # Preserve initial-load accounting; later byte ranges are seeks/resumes.
        from analytics.utils import record_audio_loaded

        initial_request = response.status_code == 200 or response.get("Content-Range", "").startswith("bytes 0-")
        # The app downloading audio for offline use isn't a listen
        # (analytics/middleware.py); listening is counted by audio_play.
        if not request.headers.get("X-Offline-Sync"):
            record_audio_loaded(request, is_initial_request=initial_request)

        # Set Content-Disposition for inline playback
        response["Content-Disposition"] = f'inline; filename="{filename}"'

        # Metadata (Adjust these as needed)
        response["X-Audio-Title"] = "The Daily Office"
        response["X-Audio-Year"] = "2025"
        response["X-Audio-Duration"] = str(duration)  # Add duration in seconds
        if not duration or duration == "Unknown":
            # A track with no readable length was cut off mid-encode. Keep
            # Cloudflare and browsers from holding on to it so the rebuilt file
            # (same name) reaches listeners as soon as it exists.
            response["Cache-Control"] = "no-store"
        else:
            # A complete track never changes: its name is a hash of its parts, and it is
            # only moved into place once fully encoded (office/combined_track.py). Every
            # listener requests the same URL, so let Cloudflare keep it for the two weeks an
            # office's audio is offered. Browsers keep it a day, since only Cloudflare's copy
            # can be purged if a track ever has to be replaced.
            response["Cache-Control"] = "public, max-age=86400, s-maxage=1209600"
        # Always, not just for requests with an Origin (the CORS middleware's
        # rule): Cloudflare keeps one copy for everyone, usually first asked for
        # by an <audio> element (no Origin), and the app's offline download
        # (fetch) needs the header on that copy too.
        response["Access-Control-Allow-Origin"] = "*"

        return response
