from unittest.mock import patch

from django.test import SimpleTestCase
from django.urls import reverse

from bible.sources import PassageNotFoundException


class BiblePassageViewTests(SimpleTestCase):
    def url(self, passage, version):
        return reverse("bible_passage_view", kwargs={"passage": passage, "version": version})

    def test_book_missing_from_translation_is_404(self):
        # The ESV XML has no Apocrypha, so the adapter can't find this book.
        response = self.client.get(self.url("Additions to Esther 1:1", "esv_xml"))
        self.assertEqual(response.status_code, 404)

    def test_passage_the_source_cannot_find_is_404(self):
        with patch("bible.api.BiblePassageView.Passage", side_effect=PassageNotFoundException()):
            response = self.client.get(self.url("Hezekiah 3:1", "esv"))
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "Passage not found."})

    def test_found_passage_is_returned(self):
        response = self.client.get(self.url("John 3:16", "esv_xml"))
        self.assertEqual(response.status_code, 200)
        self.assertIn("God so loved the world", response.json()["text"])
        self.assertEqual(response.json()["version_abbreviation"], "esv_xml")
