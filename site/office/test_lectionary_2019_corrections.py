"""Tests for the corrections of the stored 2019 lectionaries (migration 0040)."""

from bs4 import BeautifulSoup
from django.apps import apps
from django.db import connection
from django.test import SimpleTestCase, TestCase

from churchcal.models import Calendar, Commemoration, MassReading
from office.migrations._lectionary_2019_0040 import DAYS, MOVED, cut, forward
from office.models import ContentChange, Scripture, StandardOfficeDay
from office.test_alternate_readings import appointed_day, marked
from psalter.models import Psalm, PsalmVerse


def text(html):
    return BeautifulSoup(html, "html.parser").get_text(" ", strip=True)


def esv(first, last, chapter=40):
    """Verses as the ESV files have them, with a heading before each tenth one."""
    html = "<p>"
    for verse in range(first, last + 1):
        if verse % 10 == 6:
            html += f'</p>\n<h3 class="passage-heading">Heading {verse}</h3>\n<p>'
        html += f'\n<sup class="verse-num">{verse}</sup> Verse {chapter}:{verse}.'
    return html + "\n</p>"


class CutTests(SimpleTestCase):
    def test_marked_verses(self):
        html = marked(range(1, 6)) + ' <span class="chapternum">4</span>' + marked(range(1, 4), chapter=4)
        self.assertEqual(
            text(cut(html, 3, [(3, 2, 3), (3, 5, 5)])), "2 English verse 2. 3 English verse 3. 5 English verse 5."
        )
        # The number of the next chapter stands outside its verses, and goes with them.
        self.assertEqual(text(cut(html, 3, [(4, 1, 1)])), "4 Heading 1 English verse 1.")

    def test_numbered_verses(self):
        html = cut(esv(1, 38), 40, [(40, 1, 2), (40, 16, 17)])
        self.assertEqual(text(html), "1 Verse 40:1. 2 Verse 40:2. Heading 16 16 Verse 40:16. 17 Verse 40:17.")
        self.assertIn('<h3 class="passage-heading">Heading 16</h3>', html)
        self.assertNotIn("Heading 6", html)

    def test_numbered_verses_past_a_chapter(self):
        html = esv(58, 60, 7) + esv(1, 3, 8)
        self.assertEqual(text(cut(html, 7, [(7, 60, 60)])), "60 Verse 7:60.")
        self.assertEqual(text(cut(html, 7, [(8, 1, 1)])), "1 Verse 8:1.")

    def test_table_cells(self):
        html = "".join(f'<td width="100%"><sup>{verse}</sup>節{verse}</td>\n' for verse in range(1, 5))
        self.assertEqual(cut(html, 40, [(40, 2, 2)]), '<td width="100%"><sup>2</sup>節2</td>')

    def test_a_missing_verse(self):
        with self.assertRaises(ValueError):
            cut(esv(1, 10), 40, [(40, 9, 11)])


class CorrectionTests(TestCase):
    def setUp(self):
        self.calendar = Calendar.objects.create(name="ACNA", abbreviation="ACNA_BCP2019")

    def correct(self):
        with connection.schema_editor() as editor:
            forward(apps, editor)

    def commemoration(self, name):
        return Commemoration.objects.get_or_create(name=name, calendar=self.calendar)[0]

    def lesson(self, day, citation, number=1, **values):
        values = {
            "years": "ABC",
            "service": "",
            "order": number,
            "reading_type": "epistle",
            "testament": "NT",
            **values,
        }
        values["long_scripture"] = Scripture.objects.get_or_create(passage=citation)[0]
        return MassReading.objects.create(
            calendar=self.calendar,
            commemoration=self.commemoration(day),
            long_citation=citation,
            reading_number=number,
            **values,
        )

    def lessons(self, day):
        return list(
            MassReading.objects.filter(commemoration__name=day)
            .order_by("reading_number", "order")
            .values_list("long_citation", flat=True)
        )

    def test_nothing_to_correct(self):
        appointed_day()
        self.correct()
        self.assertEqual(Scripture.objects.count(), 0)
        self.assertFalse(ContentChange.objects.exists())

    def test_days(self):
        rows = [appointed_day(month=month, day=day, **{field: stored}) for month, day, field, stored, _ in DAYS]
        psalms = appointed_day(month=1, day=7, mp_psalms="37:1-18", ep_psalms="18:21-50")
        edited = appointed_day(month=12, day=25, mp_reading_1="Isaiah 9:2-7")
        self.correct()
        for row, (_, _, field, _, printed) in zip(rows, DAYS):
            row.refresh_from_db()
            self.assertEqual(getattr(row, field), printed)
            if "reading" in field:
                self.assertTrue(Scripture.objects.filter(passage=printed).exists())
        psalms.refresh_from_db()
        self.assertEqual((psalms.mp_psalms, psalms.ep_psalms), ("37:1-17", "18:21-52"))
        edited.refresh_from_db()
        self.assertEqual(edited.mp_reading_1, "Isaiah 9:2-7")
        self.assertEqual(ContentChange.objects.count(), 1)

        before = list(StandardOfficeDay.objects.order_by("pk").values())
        self.correct()
        self.assertEqual(list(StandardOfficeDay.objects.order_by("pk").values()), before)
        self.assertEqual(ContentChange.objects.count(), 1)

    def test_text_of_a_new_citation(self):
        appointed_day(month=4, day=2, mp_reading_1_abbreviated="Exodus 40:1, 16-38")
        Scripture.objects.create(
            passage="Exodus 40", esv=esv(1, 38), nrsvce=marked(range(1, 39), 40), kjv="-", niv=marked(range(1, 38), 40)
        )
        self.correct()
        new = Scripture.objects.get(passage="Exodus 40:1-2, 16-38")
        self.assertTrue(text(new.esv).startswith("1 Verse 40:1. 2 Verse 40:2. Heading 16 16 Verse 40:16."))
        self.assertTrue(text(new.nrsvce).endswith("38 English verse 38."))
        # Not stored, and stored without its last verse.
        self.assertIsNone(new.kjv)
        self.assertIsNone(new.niv)

    def test_text_of_several_passages(self):
        appointed_day(month=12, day=26, mp_reading_1="Acts 6:8-7:6")
        Scripture.objects.create(passage="Acts 6:8-7:6", esv=esv(8, 15, 6) + esv(1, 6, 7))
        Scripture.objects.create(passage="Acts 7:17-34", esv=esv(17, 34, 7))
        Scripture.objects.create(passage="Acts 7:35-8:3", esv=esv(35, 60, 7) + esv(1, 3, 8))
        self.correct()
        words = text(Scripture.objects.get(passage="Acts 6:8-7:6, 7:17-41, 44-60").esv)
        for verse in ("6:8.", "7:6.", "7:17.", "7:41.", "7:44.", "7:60."):
            self.assertIn(f"Verse {verse}", words)
        for verse in ("7:42.", "7:43.", "8:1."):
            self.assertNotIn(f"Verse {verse}", words)

    def test_communion_lessons(self):
        psalm = Psalm.objects.create(number=22, latin_title="Deus, Deus meus")
        for number in (1, 22, 23):
            PsalmVerse.objects.create(psalm=psalm, number=number, first_half=f"First {number}", second_half="second")
        values = {"service": "Liturgy of the Word", "reading_type": "psalm", "short_citation": "Psalms 22:1-11"}
        palm = self.lesson("Palm Sunday", "Psalms 22:1-21", **values)
        friday = self.lesson("Good Friday", "Psalms 22:1-21")
        Scripture.objects.create(passage="Acts 7:35-8:3", esv=esv(35, 60, 7) + esv(1, 3, 8))
        easter = self.lesson("The Fourth Sunday of Easter: Good Shepherd", "Acts 6:1-9, 7:2-2", years="A")
        Scripture.objects.filter(passage="Acts 6:1-9, 7:2-2").update(esv=esv(1, 9, 6) + esv(2, 2, 7))
        self.correct()
        for lesson in (palm, friday, easter):
            lesson.refresh_from_db()
            self.assertEqual(lesson.long_scripture.passage, lesson.long_citation)
        self.assertEqual((palm.long_citation, palm.short_citation), ("Psalms 22:1-22", "Psalms 22:1-11"))
        self.assertIn("<h3>Psalm 22:1-22</h3><h4>Deus, Deus meus</h4>", palm.long_text)
        self.assertIn("First 22", palm.long_text)
        self.assertNotIn("First 23", palm.long_text)
        self.assertEqual(friday.long_citation, "Psalms 22:1-21")
        self.assertEqual(easter.long_citation, "Acts 6:1-9, 7:2, 51-60")
        self.assertIn("Verse 7:60.", easter.long_text)
        self.assertEqual(easter.long_text, easter.long_scripture.esv)

    def test_misplaced_lessons(self):
        for other, own, citations in MOVED:
            self.commemoration(own)
            self.lesson(other, "Its own lesson")
            for number, citation in enumerate(citations, 1):
                self.lesson(other, citation, number)
        self.correct()
        for other, own, citations in MOVED:
            self.assertEqual(self.lessons(other), ["Its own lesson"])
            self.assertEqual(self.lessons(own), citations)

    def test_lessons_already_in_their_place(self):
        other, own, citations = MOVED[0]
        self.lesson(own, citations[0])
        self.lesson(other, citations[1])
        self.correct()
        self.assertEqual((self.lessons(own), self.lessons(other)), (citations[:1], citations[1:2]))

    def test_ember_saturday(self):
        lessons = ["Numbers 11:16-17, 24-29", "Psalms 99", "I Corinthians 3:5-11", "John 4:31-38"]
        for number, citation in enumerate(lessons, 1):
            self.lesson("Ember Day (Spring Friday)", citation, number, service="I", abbreviation="FRI")
            if number > 1:
                self.lesson("Ember Day (Spring Saturday)", citation, number, service="I", abbreviation="SAT")
        for _ in range(2):
            self.correct()
            self.assertEqual(self.lessons("Ember Day (Spring Friday)"), lessons)
            self.assertEqual(self.lessons("Ember Day (Spring Saturday)"), lessons)
        first = MassReading.objects.get(commemoration__name="Ember Day (Spring Saturday)", reading_number=1)
        self.assertEqual((first.abbreviation, first.long_scripture.passage), ("SAT", lessons[0]))
