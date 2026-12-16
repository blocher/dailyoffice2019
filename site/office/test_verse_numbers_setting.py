from types import SimpleNamespace

from django.test import SimpleTestCase, TestCase

from office.api.views.index import ReadingModule, prepare_reading_texts
from office.models import Scripture, Setting, SettingOption

BIBLE_GATEWAY = (
    '<p><span class="text Isa-59-1"><span class="chapternum">59 </span>Behold, the LORD\'s hand is not shortened,</span> '
    '<span class="text Isa-59-2"><sup class="versenum">2 </sup>But your iniquities have separated</span></p>'
)


def reading_module(**settings):
    return ReadingModule(SimpleNamespace(settings={"reading_headings": "on", **settings}))


class NoVerseNumbersTests(SimpleTestCase):
    def test_removes_bible_gateway_verse_and_chapter_numbers(self):
        result = Scripture.no_verse_numbers(BIBLE_GATEWAY)
        self.assertNotIn("versenum", result)
        self.assertNotIn("chapternum", result)
        self.assertIn("Behold, the LORD's hand is not shortened,</span> <span", result)
        self.assertIn(">But your iniquities", result)

    def test_removes_esv_and_oremus_verse_numbers(self):
        esv = '<p><sup class="verse-num">1</sup>In the beginning</p>'
        oremus = '<p><span class="cc vnumVis">1</span>Love righteousness</p>'
        self.assertEqual(Scripture.no_verse_numbers(esv), "<p>In the beginning</p>")
        self.assertEqual(Scripture.no_verse_numbers(oremus), "<p>Love righteousness</p>")

    def test_keeps_footnotes_and_headings(self):
        html = '<h3>The Fall</h3><p><sup class="verse-num">1</sup>Now<sup class="footnote">1</sup></p>'
        self.assertEqual(Scripture.no_verse_numbers(html), '<h3>The Fall</h3><p>Now<sup class="footnote">1</sup></p>')

    def test_text_without_numbers_is_unchanged(self):
        self.assertEqual(Scripture.no_verse_numbers("<p>Plain</p>"), "<p>Plain</p>")
        self.assertIsNone(Scripture.no_verse_numbers(None))


class ReadingVerseNumbersSettingTests(SimpleTestCase):
    def test_numbers_shown_by_default(self):
        expected = Scripture.without_opening_chapter_number(BIBLE_GATEWAY)
        self.assertEqual(reading_module().remove_headings_if_needed(BIBLE_GATEWAY), expected)
        shown = reading_module(reading_verse_numbers="show").remove_headings_if_needed(BIBLE_GATEWAY)
        self.assertEqual(shown, expected)

    def test_numbers_hidden_when_set(self):
        hidden = reading_module(reading_verse_numbers="hide").remove_headings_if_needed(BIBLE_GATEWAY)
        self.assertNotIn("versenum", hidden)
        self.assertNotIn("chapternum", hidden)


class VerseNumbersSettingMigrationTests(TestCase):
    def test_setting_defaults_to_show(self):
        setting = Setting.objects.get(name="reading_verse_numbers")
        options = SettingOption.objects.filter(setting=setting).order_by("order")
        self.assertEqual([option.value for option in options], ["show", "hide"])
        self.assertEqual([option.abbreviation for option in options], ["A", "B"])


class PsalmVerseNumbersTests(TestCase):
    def setUp(self):
        from psalter.models import Psalm, PsalmVerse

        psalm = Psalm.objects.create(number=134, latin_title="Ecce nunc")
        for number in (1, 2):
            PsalmVerse.objects.create(
                psalm=psalm, number=number, first_half=f" first half {number}", second_half=f" second half {number}."
            )

    def test_office_psalm_lines_keep_numbers_by_default(self):
        from psalter.utils import get_psalms

        prefaces = [line["preface"] for line in get_psalms("134", api=True) if line["preface"]]
        self.assertEqual(prefaces, [1, 2])

    def test_office_psalm_lines_without_numbers(self):
        from psalter.utils import get_psalms

        lines = get_psalms("134", api=True, verse_numbers=False)
        self.assertEqual([line["preface"] for line in lines if line["preface"]], [])
        self.assertIn(" first half 1 *", [line["content"] for line in lines])

    def test_psalm_html_without_numbers(self):
        from psalter.utils import get_psalms

        self.assertIn("<sup class='versenum'>1</sup>  first half 1", get_psalms("134"))
        html = get_psalms("134", verse_numbers=False)
        self.assertNotIn("versenum", html)
        self.assertIn("<p class='hanging-indent'> first half 1 <span class='asterisk'>*</span> </p>", html)

    def test_module_reads_the_setting(self):
        self.assertTrue(reading_module().show_verse_numbers)
        self.assertFalse(reading_module(reading_verse_numbers="hide").show_verse_numbers)


class ReadingsPageVerseNumbersTests(SimpleTestCase):
    def services(self):
        psalm = {
            "text": "<div class='psalm'><p class='hanging-indent'><sup class='versenum'>1</sup> Behold now</p></div>"
        }
        lesson = {"text": BIBLE_GATEWAY}
        return {
            "Evening Prayer": {
                "readings": [{"full": psalm, "abbreviated": psalm}, {"full": lesson, "abbreviated": lesson}]
            }
        }

    def test_numbers_kept_by_default(self):
        services = self.services()
        prepare_reading_texts(services, {"reading_verse_numbers": "show"})
        psalm, lesson = (reading["full"]["text"] for reading in services["Evening Prayer"]["readings"])
        self.assertIn("versenum", psalm)
        self.assertIn('<sup class="versenum">1 </sup>Behold', lesson)

    def test_numbers_hidden_in_psalms_and_lessons(self):
        services = self.services()
        prepare_reading_texts(services, {"reading_verse_numbers": "hide"})
        for reading in services["Evening Prayer"]["readings"]:
            self.assertNotIn("versenum", reading["full"]["text"])
            self.assertNotIn("chapternum", reading["full"]["text"])
