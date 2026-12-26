import datetime
from types import SimpleNamespace

from django.test import SimpleTestCase

from office.api.line import Line, drop_cap
from office.api.views.index import (
    CanticleModule,
    ComplineConclusion,
    ComplineConfession,
    ComplineOpeningSentence,
    ComplineScripture,
    Confession,
    Creed,
    Dismissal,
    FamilyMorningOpeningSentence,
    FinalPrayers,
    GreatLitanyAloneModule,
    MiddayConclusion,
    MPCollectOfTheDay,
    Preces,
    Prayers,
)

SETTINGS = {
    "language_style": "contemporary",
    "display_language": "english",
    "confession": "long",
    "absolution": "lay",
    "general_thanksgiving": "on",
    "chrysostom": "on",
    "language_style_for_our_father": "contemporary",
    "suffrages": "traditional",
    "grace": "fixed",
    "family-opening-sentence": "family-opening-sentence-fixed",
}


def office(**settings):
    return SimpleNamespace(
        settings={**SETTINGS, **settings},
        date=SimpleNamespace(
            fast_day=False,
            date=datetime.date(2026, 11, 16),
            all=[],
            all_evening=[],
            season=SimpleNamespace(name="Season after Pentecost"),
        ),
    )


def flagged(lines):
    return [line["content"].strip() for line in lines if line.get("drop_cap")]


class DropCapHelperTests(SimpleTestCase):
    def test_flags_the_first_spoken_line_only(self):
        lines = [
            Line("Venite", "heading"),
            Line("Officiant and People", "rubric"),
            Line("", "spacer"),
            Line("O Lord, open our lips;", "leader_dialogue"),
            Line("O come, let us sing unto the Lord; *", "congregation"),
            Line("let us heartily rejoice", "congregation"),
        ]
        result = drop_cap(lines)
        self.assertEqual(flagged(result), ["O come, let us sing unto the Lord; *"])
        # The lines passed in are left as they were.
        self.assertEqual(flagged(lines), [])
        self.assertEqual(drop_cap([]), [])


class DropCapSectionTests(SimpleTestCase):
    def test_creed(self):
        lines = Creed(office()).get_lines()
        self.assertEqual(flagged(lines), ["I believe in God, the Father almighty,"])

    def test_exhortation_confession_and_absolution(self):
        lines = Confession(office()).get_lines()
        self.assertEqual(len(flagged(lines)), 3)
        self.assertTrue(flagged(lines)[0].startswith("Dearly beloved"))
        self.assertEqual(flagged(lines)[1], "Almighty and most merciful Father,")
        self.assertTrue(flagged(lines)[2].startswith("Grant to your faithful people"))

    def test_short_confession_leaves_its_bidding_plain(self):
        lines = Confession(office(confession="short", absolution="priest")).get_lines()
        self.assertEqual(len(flagged(lines)), 2)
        self.assertEqual(flagged(lines)[0], "Almighty and most merciful Father,")
        self.assertTrue(flagged(lines)[1].startswith("The Almighty and merciful Lord grant you absolution"))

    def test_compline_confession(self):
        for style, whom in (("contemporary", "you"), ("traditional", "thee")):
            lines = ComplineConfession(office(language_style=style)).get_lines()
            self.assertEqual(len(flagged(lines)), 2)
            self.assertEqual(flagged(lines)[0], f"Almighty God and Father, we confess to {whom},")
            self.assertTrue(flagged(lines)[1].startswith("May almighty God grant us forgiveness"))

    def test_general_thanksgiving_and_chrysostom(self):
        lines = FinalPrayers(office()).get_lines()
        self.assertEqual(len(flagged(lines)), 2)
        self.assertEqual(flagged(lines)[0], "Almighty God, Father of all mercies,")
        self.assertTrue(flagged(lines)[1].startswith("Almighty God, you have given us grace"))

    def test_canticle(self):
        canticle = SimpleNamespace(
            template="mp1.html", latin_name="Te Deum", english_name="We Praise You", citation="", gloria=False
        )
        lines = CanticleModule(office()).get_canticle(canticle)
        self.assertEqual(flagged(lines), ["We praise you, O God; we acclaim you as Lord; *"])

    def test_collect_of_the_day(self):
        commemoration = SimpleNamespace(
            name_no_tags="Monday after the Sunday",
            rank=SimpleNamespace(name="FERIA"),
            morning_prayer_collect=SimpleNamespace(text_no_tags="Almighty God"),
        )
        day = office()
        day.date.all = [commemoration]
        lines = MPCollectOfTheDay(day).get_lines()
        self.assertEqual(flagged(lines), ["Almighty God"])

    def test_great_litany_opens_once(self):
        lines = GreatLitanyAloneModule(style="contemporary", portion="litany", office=office()).get_lines()
        litany = flagged(lines)
        # The Litany itself and the Lord's Prayer within it.
        self.assertEqual(litany[0], "O God the Father, Creator of heaven and earth,")
        self.assertEqual(len(litany), 2)

    def test_compline_reading(self):
        lines = ComplineScripture(office()).get_lines()
        self.assertEqual(len(flagged(lines)), 1)
        self.assertEqual(lines[1]["line_type"], "leader")
        self.assertTrue(lines[1]["drop_cap"])

    def test_padded_line_types_are_recognised(self):
        lines = [Line("The Great Litany", "heading     "), Line("O God the Father,", "leader      ")]
        self.assertEqual(flagged(drop_cap(lines)), ["O God the Father,"])


class DropCapVersicleTests(SimpleTestCase):
    def test_preces_open_with_the_first_versicle(self):
        lines = Preces(office()).get_formatted_lines()
        self.assertEqual(flagged(lines), ["O Lord, open our lips;"])

    def test_opening_sentence(self):
        lines = FamilyMorningOpeningSentence(office()).get_formatted_lines()
        self.assertEqual(flagged(lines), ["O Lord, open my lips, and my mouth shall show forth your praise."])

    def test_compline_opens_with_its_versicle(self):
        lines = ComplineOpeningSentence(office()).get_formatted_lines()
        self.assertEqual(flagged(lines), ["The Lord Almighty grant us a peaceful night and a perfect end."])

    def test_prayers_versicles_lords_prayer_and_suffrages(self):
        lines = Prayers(office()).get_lines()
        self.assertEqual(
            flagged(lines),
            ["The Lord be with you.", "Our Father in heaven", "O Lord, show your mercy upon us;"],
        )

    def test_dismissal_and_grace(self):
        lines = Dismissal(office()).get_lines()
        self.assertEqual(len(flagged(lines)), 2)
        self.assertEqual(flagged(lines)[0], "Let us bless the Lord.")
        self.assertTrue(flagged(lines)[1].startswith("The grace of our Lord Jesus Christ"))

    def test_midday_dismissal_and_grace(self):
        lines = MiddayConclusion(office()).get_lines()
        self.assertEqual(len(flagged(lines)), 2)
        self.assertTrue(flagged(lines)[0].startswith("Let us bless the Lord."))
        self.assertTrue(flagged(lines)[1].startswith("The grace of our Lord Jesus Christ"))

    def test_compline_dismissal_and_blessing(self):
        lines = ComplineConclusion(office()).get_lines()
        self.assertEqual(len(flagged(lines)), 2)
        self.assertEqual(flagged(lines)[0], "Let us bless the Lord.")
        self.assertTrue(flagged(lines)[1].startswith("The almighty and merciful Lord"))
