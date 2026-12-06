from datetime import date, datetime, timezone
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import pdfplumber
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.urls import reverse

from office.book_pdf import BookDocument, book_pages, html_paragraphs, paragraph, register_fonts


@override_settings(SECURE_SSL_REDIRECT=False, ALLOWED_HOSTS=["testserver"])
class BookExportTests(SimpleTestCase):
    def test_ready_pdf_is_downloaded_using_the_ticket(self):
        def build(target, start, end, kind, scope, query, collects, readings, progress):
            self.assertEqual((start, end), (date(2028, 1, 1), date(2028, 12, 31)))
            self.assertEqual((kind, scope), ("office", "morning_evening"))
            self.assertEqual(query["language_style"], "traditional")
            progress(366)
            target.write(b"%PDF-test")

        with (
            TemporaryDirectory() as temp,
            patch("office.api.views.book.book_directory", return_value=Path(temp)),
            patch("office.api.views.book.build_book", side_effect=build),
            patch("office.api.views.book._worker.submit", side_effect=lambda run, *args: run(*args)),
            patch("office.api.views.book.timezone.now", return_value=datetime(2028, 6, 1, tzinfo=timezone.utc)),
            patch("office.api.views.book.connections.close_all"),
        ):
            result = self.client.post(
                reverse("book_export"),
                {
                    "start": "2028-01-01",
                    "scope": "morning_evening",
                    "settings": {"language_style": "traditional"},
                },
                content_type="application/json",
            )
            self.assertEqual(result.status_code, 202)
            ticket = result.json()["ticket"]
            self.addCleanup(cache.delete, f"office-book:{ticket}")
            progress = self.client.get(reverse("book_export_status", args=[ticket]))
            self.assertEqual(
                progress.json(), {"state": "ready", "days": 366, "done": 366, "filename": "daily-office-2028.pdf"}
            )
            response = self.client.get(reverse("book_export_download", args=[ticket]))
            self.assertEqual(response["Content-Type"], "application/pdf")
            self.assertEqual(response["Cache-Control"], "private, no-store")
            self.assertEqual(b"".join(response.streaming_content), b"%PDF-test")
            response.close()

    def test_rejects_other_dates_and_invalid_choices(self):
        for options in ({"start": "2001-01-01"}, {"start": "2001-02-29"}, {"kind": "other"}):
            with self.subTest(options=options):
                result = self.client.post(reverse("book_export"), options, content_type="application/json")
                self.assertEqual(result.status_code, 400)

    def test_date_dividers_and_service_breaks_survive_pdf_pagination(self):
        register_fonts()

        def sections(day):
            yield "Morning Prayer", [
                paragraph("The First Lesson", "heading"),
                *html_paragraphs(
                    "<p>Opening text <strong>in bold</strong>.</p>"
                    "<iframe>Audio player</iframe><p>Reading continues here. The Lᴏʀᴅ’s Prayer. 主禱文。</p>",
                ),
                paragraph(" ".join(["Long reading."] * 750), "body"),
                paragraph("The morning office ends here.", "body"),
            ]
            yield "Evening Prayer", [paragraph("The evening office begins here.", "body")]

        target = BytesIO()
        progress = []
        document = BookDocument(
            target, book_pages(date(2028, 2, 28), date(2028, 2, 29), "english", sections, progress.append)
        )
        document.build([document.next_day])
        with pdfplumber.open(target) as pdf:
            # Small capitals share a baseline and have different glyph heights.
            pages = [page.extract_text(y_tolerance=7) for page in pdf.pages]
            self.assertEqual(pages[0], "Monday, February 28, 2028")
            self.assertTrue(pages[1].startswith("MORNING PRAYER"), pages[1][:200])
            self.assertIn("The First Lesson", pages[1])
            self.assertIn("Opening text in bold.", pages[1])
            self.assertIn("LORD’s Prayer. 主禱文。", pages[1])
            self.assertNotIn("Audio player", "\n".join(pages))
            evening = next(index for index, page in enumerate(pages) if page.startswith("EVENING PRAYER"))
            self.assertIn("The morning office ends here.", pages[evening - 1])
            self.assertEqual(pages[evening + 1], "Tuesday, February 29, 2028")
            self.assertEqual(progress, [1, 2])
