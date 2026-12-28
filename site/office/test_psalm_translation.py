from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase

from office.api.views.index import (
    ComplinePsalms,
    FamilyCloseOfDayPsalm,
    FamilyMiddayPsalm,
    FamilyMorningPsalm,
    MiddayPsalms,
)


class PsalmTranslationTests(SimpleTestCase):
    """The psalms of these offices follow Psalms Translation; the Gloria Patri follows Language Style."""

    modules = (MiddayPsalms, ComplinePsalms, FamilyMorningPsalm, FamilyMiddayPsalm, FamilyCloseOfDayPsalm)

    def check(self, language_style, psalm_translation, gloria_patri):
        for module_class in self.modules:
            with self.subTest(module=module_class.__name__):
                module = module_class(
                    SimpleNamespace(
                        settings={
                            "language_style": language_style,
                            "psalm_translation": psalm_translation,
                            "psalm_style": "whole_verse",
                        }
                    )
                )
                with (
                    patch("office.api.views.index.get_psalms", return_value=[]) as get_psalms,
                    patch.object(module_class, "_ftl", return_value=[]) as ftl,
                ):
                    module.get_lines()
                self.assertEqual(get_psalms.call_args.kwargs["language_style"], psalm_translation)
                ftl.assert_called_once_with(gloria_patri)

    def test_traditional_psalms_with_contemporary_prayers(self):
        self.check("contemporary", "traditional", "gloria_patri")

    def test_contemporary_psalms_with_traditional_prayers(self):
        self.check("traditional", "contemporary", "gloria_patri_traditional")
