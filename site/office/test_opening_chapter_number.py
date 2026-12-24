from django.test import SimpleTestCase

from office.models import Scripture


class OpeningChapterNumberTests(SimpleTestCase):
    def test_opening_chapter_number_becomes_verse_one(self):
        html = (
            '<p><span class="text Isa-59-1"><span class="chapternum">59 </span>Behold, the LORD\'s hand</span>'
            '<span class="text Isa-59-2"><sup class="versenum">2 </sup>But your iniquities</span></p>'
        )
        result = Scripture.without_opening_chapter_number(html)
        self.assertNotIn("chapternum", result)
        self.assertIn('<sup class="versenum">1 </sup>Behold', result)
        self.assertIn('<sup class="versenum">2 </sup>But', result)

    def test_opening_chapter_number_after_a_heading(self):
        html = (
            "<h3>Judgment and Redemption</h3>"
            '<p><span class="text Isa-59-1"><span class="chapternum">59 </span>Behold</span></p>'
        )
        result = Scripture.without_opening_chapter_number(html)
        self.assertIn("<h3>Judgment and Redemption</h3>", result)
        self.assertIn('<sup class="versenum">1 </sup>Behold', result)

    def test_later_chapter_numbers_are_kept(self):
        html = (
            '<p><sup class="versenum">20 </sup>And when he was demanded</p>'
            '<p><span class="chapternum">18 </span>And he spake a parable</p>'
        )
        self.assertEqual(Scripture.without_opening_chapter_number(html), html)

    def test_opening_chapter_number_of_the_kjv_apocrypha(self):
        # These readings come from Oremus, which has its own classes for the numbers.
        html = '<p><span class="cc vnumVis">8</span>Wisdom reacheth mightily. <sup>2\xa0</sup>I loved her.</p>'
        self.assertEqual(
            Scripture.without_opening_chapter_number(html),
            '<p><sup class="versenum">1 </sup>Wisdom reacheth mightily. <sup>2\xa0</sup>I loved her.</p>',
        )

    def test_later_chapter_numbers_of_the_kjv_apocrypha_are_kept(self):
        html = (
            '<p><sup class="ww vnumVis">16\xa0</sup>But ungodly men called it to them. '
            '<span class="cc vnumVis">2</span>For the ungodly said</p>'
        )
        self.assertEqual(Scripture.without_opening_chapter_number(html), html)

    def test_text_without_chapter_numbers_is_unchanged(self):
        html = '<p><sup class="verse-num">1</sup>In the beginning</p>'
        self.assertEqual(Scripture.without_opening_chapter_number(html), html)
        self.assertIsNone(Scripture.without_opening_chapter_number(None))
        self.assertEqual(Scripture.without_opening_chapter_number(""), "")


class ReadingsPageTests(SimpleTestCase):
    def test_readings_page_texts_get_verse_one(self):
        from office.api.views.index import prepare_reading_texts

        lesson = {"text": '<p><span class="chapternum">59 </span>Behold</p>'}
        missing = {"text": None}
        services = {
            "Evening Prayer": {"readings": [{"full": lesson, "abbreviated": lesson}]},
            "Mass": {"readings": [{"full": missing, "abbreviated": missing}]},
        }
        prepare_reading_texts(services)
        self.assertEqual(lesson["text"], '<p><sup class="versenum">1 </sup>Behold</p>')
        self.assertIsNone(missing["text"])
