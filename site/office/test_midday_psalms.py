from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase

from office.api.views.index import ComplinePsalms, MiddayPsalms


class PsalmTranslationTests(SimpleTestCase):
    """The psalms of Midday Prayer and Compline follow Psalms Translation; the Gloria Patri follows the prayers."""

    def check(self, language_style, psalm_translation, gloria_patri):
        settings = {
            "language_style": language_style,
            "psalm_translation": psalm_translation,
            "psalm_style": "whole_verse",
        }
        for psalms in (MiddayPsalms, ComplinePsalms):
            with (
                self.subTest(psalms.__name__),
                patch("office.api.views.index.get_psalms", return_value=[]) as get_psalms,
                patch.object(psalms, "_ftl", return_value=[]) as ftl,
            ):
                psalms(SimpleNamespace(settings=settings)).get_lines()
                self.assertEqual(get_psalms.call_args.kwargs["language_style"], psalm_translation)
                ftl.assert_called_once_with(gloria_patri)

    def test_traditional_psalms_with_contemporary_prayers(self):
        self.check("contemporary", "traditional", "gloria_patri")

    def test_contemporary_psalms_with_traditional_prayers(self):
        self.check("traditional", "contemporary", "gloria_patri_traditional")
