import csv
import datetime
import re
from pathlib import Path
from types import SimpleNamespace

from django.test import SimpleTestCase

from office.api.line import Line
from office.api.sign_of_the_cross import CROSS, RULES, add_signs_of_the_cross, show_signs_of_the_cross, with_cross
from office.api.views import Module
from office.api.views import index as views

TEXTS = Path(__file__).parent / "api" / "texts"
VIEWS = Path(__file__).parent / "api" / "views" / "index.py"


class WithCrossTests(SimpleTestCase):
    def test_marks_the_customary_places(self):
        cases = {
            "O Lord, open our lips;": "✠ O Lord, open our lips;",
            "O Lord, open thou our lips;": "✠ O Lord, open thou our lips;",
            "O God, make speed to save us;": "✠ O God, make speed to save us;",
            "The Lord Almighty grant us a peaceful night and a perfect end.": "✠ The Lord Almighty grant us a peaceful night and a perfect end.",
            "Our help is in the Name of the Lord;": "✠ Our help is in the Name of the Lord;",
            "Blessed be the Lord, the God of Israel; *": "✠ Blessed be the Lord, the God of Israel; *",
            "Blessed be the Lord God of Israel, *": "✠ Blessed be the Lord God of Israel, *",
            "My soul magnifies the Lord, *": "✠ My soul magnifies the Lord, *",
            "My soul doth magnify the Lord, *": "✠ My soul doth magnify the Lord, *",
            "Lord, now let your servant depart in peace, *": "✠ Lord, now let your servant depart in peace, *",
            "Lord, now lettest thou thy servant depart in peace, *": "✠ Lord, now lettest thou thy servant depart in peace, *",
            "let us never be put to shame.": "✠ let us never be put to shame.",
            "Let me never be confounded.": "✠ Let me never be confounded.",
            "and the life everlasting. Amen.": "✠ and the life everlasting. Amen.",
            "May almighty God grant us forgiveness of all our sins, and the grace and comfort of the Holy Spirit.": "✠ May almighty God grant us forgiveness of all our sins, and the grace and comfort of the Holy Spirit.",
            "May the God of hope fill us with all joy and peace in believing through the power of the Holy Spirit.": "✠ May the God of hope fill us with all joy and peace in believing through the power of the Holy Spirit.",
        }
        for text, marked in cases.items():
            with self.subTest(text=text):
                self.assertEqual(with_cross(text), marked)

    def test_absolution_marks_the_pardon(self):
        long = "Almighty God ... live. He has empowered ... sins. He pardons and absolves all who truly repent."
        self.assertEqual(
            with_cross(long),
            "Almighty God ... live. He has empowered ... sins. ✠ He pardons and absolves all who truly repent.",
        )
        self.assertTrue(
            with_cross(
                "The Almighty and merciful Lord grant you absolution and remission of all your sins."
            ).startswith("✠ The Almighty")
        )

    def test_leaves_other_text_alone(self):
        for text in [
            "O Lord, make haste to help us.",
            "Grant to your faithful people, merciful Lord, pardon and peace; that we may be cleansed from all our sins.",
            "Glory to God whose power, working in us, can do infinitely more than we can ask or imagine.",
            "And grant that in the world to come we may have life everlasting. Amen.",
            "Let us bless the Lord.",
            None,
        ]:
            with self.subTest(text=text):
                self.assertIsNone(with_cross(text))

    def test_marks_a_line_only_once(self):
        self.assertIsNone(with_cross("✠ O God, make speed to save us;"))

    def test_every_rule_matches_the_prayer_book_texts(self):
        # A guard against the wording of a text changing under a rule.
        lines = []
        for path in TEXTS.glob("*.csv"):
            with path.open(encoding="utf-8", newline="") as file:
                lines += [row[0].strip() for row in csv.reader(file, skipinitialspace=True) if row]
        lines += re.findall(r'"([^"\n]+)"', VIEWS.read_text(encoding="utf-8"))
        for rule in RULES:
            with self.subTest(rule=rule.pattern):
                self.assertTrue(any(rule.search(line) for line in lines), rule.pattern)


class SettingTests(SimpleTestCase):
    def test_off_unless_chosen(self):
        self.assertFalse(show_signs_of_the_cross({}))
        self.assertFalse(show_signs_of_the_cross(None))
        self.assertFalse(show_signs_of_the_cross({"sign_of_the_cross": "hide"}))
        self.assertTrue(show_signs_of_the_cross({"sign_of_the_cross": "show"}))

    def test_only_spoken_lines(self):
        lines = [
            Line("O God, make speed to save us", "heading"),
            Line("O God, make speed to save us;", "rubric"),
            Line("O God, make speed to save us;", "leader_dialogue      "),
        ]
        marked = add_signs_of_the_cross(lines)
        self.assertEqual([line["content"].startswith(CROSS) for line in marked], [False, False, True])
        # The lines passed in are not changed.
        self.assertFalse(lines[2]["content"].startswith(CROSS))


class Preces(Module):
    name = "Preces"

    def get_lines(self):
        return [
            Line("The Preces", "heading"),
            Line("O Lord, open our lips;", "leader_dialogue"),
            Line("And our mouth shall proclaim your praise.", "congregation_dialogue"),
        ]


class ModuleTests(SimpleTestCase):
    def office(self, **settings):
        return SimpleNamespace(settings={"display_language": "english", **settings})

    def test_hidden_by_default(self):
        lines = Preces(self.office()).get_formatted_lines()
        self.assertNotIn(CROSS, "".join(line["content"] for line in lines))

    def test_shown_when_chosen_with_the_same_audio(self):
        plain = Preces(self.office()).get_formatted_lines()
        marked = Preces(self.office(sign_of_the_cross="show")).get_formatted_lines()
        self.assertEqual(marked[1]["content"], "✠ O Lord, open our lips;")
        self.assertEqual(marked[2]["content"], "And our mouth shall proclaim your praise.")
        # The audio ids (and so the office audio) don't change.
        self.assertEqual([line["audio_id"] for line in plain], [line["audio_id"] for line in marked])
        self.assertEqual([line["id"] for line in plain], [line["id"] for line in marked])


class OfficeModuleTests(SimpleTestCase):
    """The marks in the offices themselves, in both language styles."""

    def office(self, weekday=6, **settings):
        defaults = {
            "language_style": "contemporary",
            "language_style_for_our_father": "contemporary",
            "display_language": "english",
            "national_holidays": "us",
            "suffrages": "a",
            "collects": "weekly",
            "extra_collects": [],
            "general_thanksgiving": "on",
            "chrysostom": "on",
            "grace": "rotating",
            "confession": "long",
            "absolution": "priest",
            "canticle_rotation": "default",
            "mp_great_litany": "mp_litany_off",
            "ep_great_litany": "ep_litany_off",
            "sign_of_the_cross": "show",
        }
        defaults.update(settings)
        season = SimpleNamespace(name="Season After Pentecost", colors=[], color="green")
        date = datetime.date(2026, 9, 28) + datetime.timedelta(days=weekday)
        return SimpleNamespace(
            settings=defaults,
            date=SimpleNamespace(
                date=date,
                fast_day=0,
                season=season,
                evening_season=season,
                all=[],
                all_evening=[],
                primary=SimpleNamespace(rank=SimpleNamespace(name="SUNDAY"), name="Sunday"),
                primary_evening=None,
            ),
        )

    @staticmethod
    def marked(module):
        return [line["content"] for line in module.get_formatted_lines() or [] if CROSS in str(line.get("content"))]

    def test_marks_in_each_office(self):
        expected = {
            "contemporary": {
                "Preces": ["✠ O Lord, open our lips;", "✠ O God, make speed to save us;"],
                "Creed": ["✠ and the life everlasting. Amen."],
                "MPFirstCanticle": ["✠ let us never be put to shame."],
                "MPSecondCanticle": ["✠ Blessed be the Lord, the God of Israel; *"],
                "EPFirstCanticle": ["✠ My soul magnifies the Lord, *"],
                "EPSecondCanticle": ["✠ Lord, now let your servant depart in peace, *"],
                "MiddayInvitatory": ["✠ O God, make speed to save us;"],
                "ComplineOpeningSentence": [
                    "✠ The Lord Almighty grant us a peaceful night and a perfect end.",
                    "✠ Our help is in the Name of the Lord;",
                ],
                "ComplineCanticle": ["✠ Lord, now let your servant depart in peace, *"],
            },
            "traditional": {
                "Preces": ["✠ O Lord, open thou our lips;", "✠ O God, make speed to save us;"],
                "Creed": ["✠ and the life everlasting. Amen."],
                "MPFirstCanticle": ["✠ Let me never be confounded."],
                "MPSecondCanticle": ["✠ Blessed be the Lord God of Israel, *"],
                "EPFirstCanticle": ["✠ My soul doth magnify the Lord, *"],
                "EPSecondCanticle": ["✠ Lord, now lettest thou thy servant depart in peace, *"],
            },
        }
        for style, modules in expected.items():
            for name, lines in modules.items():
                with self.subTest(style=style, module=name):
                    module = getattr(views, name)(self.office(language_style=style))
                    self.assertEqual(self.marked(module), lines)

    def test_blessings_at_the_end(self):
        for name in ("Dismissal", "MiddayConclusion"):
            with self.subTest(module=name):
                (line,) = self.marked(getattr(views, name)(self.office()))
                self.assertTrue(line.startswith("✠ The grace of our Lord Jesus Christ"))
        (line,) = self.marked(views.ComplineConfession(self.office()))
        self.assertTrue(line.startswith("✠ May almighty God grant us forgiveness"))
        (line,) = self.marked(views.ComplineConclusion(self.office()))
        self.assertTrue(line.startswith("✠ The almighty and merciful Lord, Father, Son, and Holy Spirit"))

    def test_absolution(self):
        (line,) = self.marked(views.Confession(self.office(confession="long")))
        self.assertIn(". ✠ He pardons and absolves", line)
        (line,) = self.marked(views.Confession(self.office(confession="long", language_style="traditional")))
        self.assertIn(". ✠ He pardoneth and absolveth", line)
        (line,) = self.marked(views.Confession(self.office(confession="short")))
        self.assertTrue(line.startswith("✠ The Almighty and merciful Lord grant you absolution"))
        # Said by a lay officiant, it is a prayer, not an absolution.
        self.assertEqual(self.marked(views.Confession(self.office(confession="short", absolution="lay"))), [])

    def test_none_when_off(self):
        for name in ("Preces", "Creed", "MPSecondCanticle", "Dismissal", "ComplineOpeningSentence"):
            with self.subTest(module=name):
                self.assertEqual(self.marked(getattr(views, name)(self.office(sign_of_the_cross="hide"))), [])
