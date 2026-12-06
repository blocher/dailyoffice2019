from types import SimpleNamespace
from unittest.mock import patch

from django.test import TestCase

from office.api.views.index import GenericDailyOfficeSerializer, ReadingModule
from office.models import Scripture


def module(translation):
    office = SimpleNamespace(
        settings=dict(
            bible_translation=translation,
            display_language="english",
            reading_length="full",
            reading_headings="on",
            reading_audio="off",
        ),
    )
    return ReadingModule(office)


def reading(citation="Isaiah 9:2-7"):
    return SimpleNamespace(long_citation=citation, short_citation=None, short_text=None, testament="OT")


@patch.object(GenericDailyOfficeSerializer, "reading_voice", return_value=None)
@patch.object(GenericDailyOfficeSerializer, "handle_html", side_effect=lambda text, **kwargs: text)
class MassReadingTranslationTests(TestCase):
    """BugSnag 6b0c4af08f6b33f6cc7ca16b: a Eucharistic lesson with no text in the
    chosen translation passed None to handle_html and crashed the whole office."""

    def test_missing_translation_falls_back(self, handle_html, reading_voice):
        Scripture.objects.create(passage="Isaiah 9:2-7", esv="<p>ESV text</p>", nrsvce="<p>NRSVCE text</p>", nvi=None)
        lines = module("nvi").get_mass_reading_lines(reading())
        self.assertIn("<p>NRSVCE text</p>", [line["content"] for line in lines])

    def test_requested_translation_is_used_when_present(self, handle_html, reading_voice):
        Scripture.objects.create(passage="Isaiah 9:2-7", esv="<p>ESV text</p>", nrsvce="<p>NRSVCE text</p>")
        lines = module("esv").get_mass_reading_lines(reading())
        self.assertIn("<p>ESV text</p>", [line["content"] for line in lines])

    def test_no_text_in_any_translation_omits_the_reading(self, handle_html, reading_voice):
        Scripture.objects.create(passage="Isaiah 9:2-7")
        self.assertEqual(module("nvi").get_mass_reading_lines(reading()), [])
        handle_html.assert_not_called()
