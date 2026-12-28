"""Holy days that meet: the choice between two (?alternates=2026-12-28), and what is transferred (BCP 2019, pages 687-690)."""

import datetime
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch

from django.test import TestCase

from churchcal import calculations
from churchcal.calculations import (
    ALL_SAINTS_ALSO_ON_SUNDAY,
    MAY_BE_OBSERVED_ON_SUNDAY,
    CalendarDate,
    ChurchYear,
    alternates_near,
)
from churchcal.models import Calendar, CommemorationRank, SanctoraleCommemoration
from office.api.views.index import Office
from office.models import HolyDayOfficeDay, StandardOfficeDay, ThirtyDayPsalterDay

SUNDAY, MONDAY = datetime.date(2026, 12, 27), datetime.date(2026, 12, 28)


class FeastChoiceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.calendar = Calendar.objects.create(name="Test", year="2019", abbreviation="ACNA_BCP2019")
        ranks = (
            ("PRINCIPAL_FEAST", 1, True),
            ("SUNDAY", 2, True),
            ("HOLY_DAY", 3, True),
            ("ALTERNATE_SUNDAY", 4, False),
            ("PRIVILEGED_OBSERVANCE", 1, True),
            ("FERIA", 7, False),
            ("COMMEMORATION_ANGLICAN", 8, False),
        )
        cls.ranks = {
            name: CommemorationRank.objects.create(
                name=name, formatted_name=name, precedence_rank=precedence, required=required, calendar=cls.calendar
            )
            for name, precedence, required in ranks
        }
        cls.john = cls.feast("John, Apostle and Evangelist", "HOLY_DAY", 27)
        cls.innocents = cls.feast("The Holy Innocents", "HOLY_DAY", 28)
        cls.sunday = cls.feast("The First Sunday of Christmas", "SUNDAY", 27)
        cls.becket = cls.feast("Thomas Becket", "COMMEMORATION_ANGLICAN", 29)
        cls.privileged = cls.feast("A Day of Easter Week", "PRIVILEGED_OBSERVANCE", 30)
        cls.principal = cls.feast("A Principal Feast", "PRINCIPAL_FEAST", 28)
        readings = {
            f"{office}_{field}": "1"
            for office in ("mp", "ep")
            for field in ("psalms", "reading_1", "reading_2", "reading_1_testament", "reading_2_testament")
        }
        for day in (27, 28):
            StandardOfficeDay.objects.create(month=12, day=day, **readings)
            ThirtyDayPsalterDay.objects.create(day=day, mp_psalms="1", ep_psalms="2")
        cls.own_readings = HolyDayOfficeDay.objects.create(commemoration=cls.innocents, **readings)

    @classmethod
    def feast(cls, name, rank, day):
        return SanctoraleCommemoration.objects.create(
            name=name, rank=cls.ranks[rank], calendar=cls.calendar, color="white", month=12, day=day
        )

    def day(self, *feasts, season="Christmastide", date=MONDAY, alternates=()):
        date = CalendarDate(date, self.calendar, SimpleNamespace(mass_year="B", alternates=alternates))
        date.season = SimpleNamespace(name=season, rank=self.ranks["FERIA"], color="white", alternate_color=None)
        for feast in feasts:
            date.add_commemoration(feast)
        date.apply_rules()
        date.evening_required = date.required.copy()
        date.evening_optional = date.optional.copy()
        return date

    @staticmethod
    def names(feasts):
        return [feast.name for feast in feasts]

    def office(self, date, **query):
        with (
            patch("office.api.views.index.get_calendar_date", return_value=date),
            patch("office.api.views.index.Settings", return_value={}),
        ):
            return Office(SimpleNamespace(GET=query), 2026, 12, 28)

    def test_the_calendars_own_feast_is_kept_by_default(self):
        for query in ({}, {"alternates": ""}, {"alternates": "nonsense,2026-13-45,2026-12-28x"}):
            with self.subTest(query=query):
                # Each day marks the feasts it moves, so each needs its own.
                office = self.office(self.day(deepcopy(self.john), deepcopy(self.innocents)), **query)
                self.assertEqual(office.date.primary.name, "John, Apostle and Evangelist")
                self.assertEqual(self.names(office.date.all), ["John, Apostle and Evangelist", "FERIA"])
                self.assertEqual(self.names(office.date.all_evening), ["John, Apostle and Evangelist", "FERIA"])
                self.assertEqual(
                    office.date.feast_choices,
                    [
                        {"value": "primary", "name": "John, Apostle and Evangelist", "note": "", "selected": True},
                        {"value": "alternate", "name": "The Holy Innocents", "note": "", "selected": False},
                    ],
                )

    def test_the_alternate_is_kept_as_the_holy_day_it_is(self):
        office = self.office(self.day(self.john, self.innocents, alternates=[MONDAY]))
        for kept in (office.date.primary, office.date.primary_evening):
            self.assertEqual(kept.name, "The Holy Innocents")
            self.assertEqual(kept.rank.name, "HOLY_DAY")
            self.assertEqual(kept.pk, self.innocents.pk)
        self.assertEqual(office.office_readings, self.own_readings)
        self.assertEqual(self.names(office.date.all), ["The Holy Innocents", "FERIA"])
        self.assertEqual(self.names(office.date.all_evening), ["The Holy Innocents", "FERIA"])
        # The choices keep their order, so the reader can go back.
        self.assertEqual(
            [(choice["value"], choice["selected"]) for choice in office.date.feast_choices],
            [("primary", False), ("alternate", True)],
        )

    def test_days_without_a_choice_ignore_the_parameter(self):
        days = {
            "one feast": self.day(self.john, alternates=[MONDAY]),
            "principal feast": self.day(self.principal, self.innocents, alternates=[MONDAY]),
            "season without alternates": self.day(self.john, self.innocents, season="Lent", alternates=[MONDAY]),
        }
        for label, date in days.items():
            with self.subTest(label):
                primary = date.primary
                office = self.office(date)
                self.assertIs(office.date.primary, primary)
                self.assertEqual(office.date.feast_choices, [])

    def test_a_holy_day_on_a_sunday_is_kept_or_transferred(self):
        sunday, john = "The First Sunday of Christmas", "John, Apostle and Evangelist"
        for alternates, kept in ((), john), ((SUNDAY,), sunday):
            with self.subTest(kept=kept):
                date = self.day(self.sunday, self.john, date=SUNDAY, alternates=alternates)
                date = self.office(date).date
                self.assertEqual(self.names(date.all), [kept])
                self.assertEqual(date.primary.rank.name, "SUNDAY" if alternates else "HOLY_DAY")
                self.assertEqual(date.primary.pk, (self.sunday if alternates else self.john).pk)
                self.assertEqual(
                    [(choice["name"], choice["note"], choice["selected"]) for choice in date.feast_choices],
                    [(john, MAY_BE_OBSERVED_ON_SUNDAY, kept == john), (sunday, "", kept == sunday)],
                )

    def test_a_holy_day_not_kept_on_its_sunday_is_transferred(self):
        def transfers(*feasts, alternates=(), date=MONDAY):
            date = CalendarDate(date, self.calendar, SimpleNamespace(alternates=alternates))
            date.season = SimpleNamespace(
                name="Christmastide", rank=self.ranks["FERIA"], color="white", alternate_color=None
            )
            date.required = list(feasts)
            return date, date.apply_rules()

        self.assertEqual(transfers(self.sunday, self.john, date=SUNDAY)[1], [])
        _, moved = transfers(self.sunday, self.john, date=SUNDAY, alternates=[SUNDAY])
        note = "transferred from December 27th, the First Sunday of Christmas"
        self.assertEqual([(feast.pk, feast.observance_note) for feast in moved], [(self.john.pk, note)])
        # Moved again, it is still transferred from its own day.
        _, again = transfers(self.innocents, *moved)
        self.assertEqual([feast.observance_note for feast in again], [note])
        # One moved onto a Sunday from another day doesn't take its place.
        date, _ = transfers(self.sunday, *moved, date=SUNDAY)
        self.assertEqual(self.names(date.all), ["The First Sunday of Christmas", "John, Apostle and Evangelist"])

    def test_all_saints_sunday_may_be_kept_instead_of_the_sunday(self):
        all_saints = self.feast("All Saints' Sunday", "ALTERNATE_SUNDAY", 27)
        sunday = "The First Sunday of Christmas"
        for alternates, kept in ((), self.sunday), ((SUNDAY,), all_saints), ((MONDAY,), self.sunday):
            with self.subTest(alternates=alternates):
                date = CalendarDate(SUNDAY, self.calendar, SimpleNamespace(mass_year="B", alternates=alternates))
                date.season = SimpleNamespace(name="Season After Pentecost", rank=self.ranks["FERIA"])
                date.add_commemoration(all_saints)
                date.add_commemoration(self.sunday)
                self.assertEqual(date.apply_rules(), [])
                self.assertIsNone(date.monday_offer)
                date.keep_one_feast()
                self.assertEqual(self.names(date.all), [kept.name])
                self.assertEqual(date.primary.pk, kept.pk)
                self.assertEqual(date.primary.rank.name, "SUNDAY" if kept is self.sunday else "HOLY_DAY")
                self.assertEqual(
                    [(choice["name"], choice["note"], choice["selected"]) for choice in date.feast_choices],
                    [
                        (sunday, "", kept is self.sunday),
                        ("All Saints' Sunday", ALL_SAINTS_ALSO_ON_SUNDAY, kept is all_saints),
                    ],
                )

    def monday(self, *feasts, alternates=()):
        """A Monday after John, Apostle and Evangelist, on a Sunday."""
        year = SimpleNamespace(mass_year="B", alternates=alternates)
        sunday = CalendarDate(SUNDAY, self.calendar, year)
        monday = CalendarDate(MONDAY, self.calendar, year)
        for day in (sunday, monday):
            day.season = SimpleNamespace(
                name="Christmastide", rank=self.ranks["FERIA"], color="white", alternate_color=None
            )
        sunday.required = [self.sunday, deepcopy(self.john)]
        for feast in feasts:
            monday.add_commemoration(deepcopy(feast))
        monday.required = sunday.apply_rules() + monday.required
        monday.sunday_feast = sunday.monday_offer
        monday.apply_rules()
        monday.keep_one_feast()
        return monday

    def test_an_ordinary_monday_may_have_the_holy_day_of_its_sunday(self):
        john = "John, Apostle and Evangelist"
        for alternates, kept in ((), "FERIA"), ((MONDAY,), john):
            with self.subTest(kept=kept):
                monday = self.monday(self.becket, alternates=alternates)
                self.assertEqual(monday.primary.name, kept)
                # Becket is no third choice.
                self.assertEqual(
                    [(choice["name"], choice["selected"]) for choice in monday.feast_choices],
                    [("FERIA", kept == "FERIA"), (john, kept == john)],
                )
        # Kept as a Sunday by choice: the holy day has only Monday to go to.
        monday = self.monday(alternates=(SUNDAY,))
        self.assertEqual((monday.primary.name, monday.feast_choices), (john, []))

    def test_no_holy_day_of_a_sunday_is_offered_instead_of_a_principal_feast(self):
        monday = self.monday(self.principal)
        self.assertEqual((monday.primary.name, monday.has_choice), ("A Principal Feast", False))

    def test_a_sunday_of_advent_lent_or_easter_is_kept(self):
        for season in ("Advent", "Lent", "Holy Week", "Eastertide"):
            with self.subTest(season=season):
                date = self.day(self.sunday, deepcopy(self.john), date=SUNDAY, season=season)
                self.assertEqual((date.primary.rank.name, date.has_choice), ("SUNDAY", False))

    def kept_from_saturday(self, *alternates):
        """The feasts kept from December 26 to 31, morning and evening, when these days' alternates are kept."""
        days = {}

        def december(day):
            return datetime.date(2026, 12, day)

        def seasons(year, date):
            date.season = date.evening_season = SimpleNamespace(
                name="Christmastide", rank=self.ranks["FERIA"], color="white", alternate_color=None
            )

        with (
            patch.object(ChurchYear, "_set_season", seasons),
            patch.object(calculations, "advent", lambda year: datetime.date(year, 12, 26 if year == 2026 else 1)),
            patch.object(CalendarDate, "append_feria_if_needed"),
            patch.object(calculations.SetNamesAndCollects, "feria_collect"),
            patch.object(CalendarDate, "proper", None),
            patch.object(ChurchYear, "daterange", lambda year, first, last: map(december, range(26, 32))),
        ):
            for name, rank, day in (
                ("Stephen", "HOLY_DAY", 26),
                ("Saturday", "FERIA", 26),
                ("David", "COMMEMORATION_ANGLICAN", 30),
                ("Wyclif", "COMMEMORATION_ANGLICAN", 31),
            ):
                SanctoraleCommemoration.objects.get_or_create(
                    name=name, rank=self.ranks[rank], calendar=self.calendar, color="white", month=12, day=day
                )
            SanctoraleCommemoration.objects.filter(rank=self.ranks["PRIVILEGED_OBSERVANCE"]).delete()
            SanctoraleCommemoration.objects.filter(rank=self.ranks["PRINCIPAL_FEAST"]).delete()
            year = ChurchYear(2026, alternates=map(december, alternates))
        for date in year.dates.values():
            date.keep_one_feast()
            days[date.date.day] = (self.names(date.all), self.names(date.all_evening), date.feast_choices)
        return days

    def test_a_choice_carries_over_to_the_days_after(self):
        john, innocents, becket = "John, Apostle and Evangelist", "The Holy Innocents", "Thomas Becket"
        sunday = "The First Sunday of Christmas"
        expected = {
            (): (john, innocents, becket),
            (27,): (sunday, john, innocents),
            # With John kept on Sunday, Monday offers him too: kept there, he leaves the Sunday.
            (28,): (sunday, john, innocents),
            (27, 28): (sunday, innocents, john),
        }
        for alternates, feasts in expected.items():
            with self.subTest(alternates=alternates):
                days = self.kept_from_saturday(*alternates)
                self.assertEqual(tuple(days[day][0][0] for day in (27, 28, 29)), feasts)
                self.assertEqual(days[30][0], ["David", becket] if alternates else ["David"])
                self.assertEqual(
                    [[(choice["name"], choice["selected"]) for choice in days[day][2]] for day in (27, 28)],
                    [
                        [(john, not alternates), (sunday, bool(alternates))],
                        (
                            [(john, 28 not in alternates), (innocents, 28 in alternates)]
                            if 27 in alternates
                            else [(innocents, 28 not in alternates), (john, 28 in alternates)]
                        ),
                    ],
                )
                notes = [choice["note"] for choice in days[28][2] if choice["name"] == john]
                self.assertEqual(notes, ["transferred from December 27th, the First Sunday of Christmas"])
                # Saturday evening is the eve of whichever is kept on Sunday, in place of the feria.
                self.assertEqual(days[26][0], ["Stephen", "Saturday"])
                self.assertEqual(days[26][1], ["Stephen", f"Eve of {feasts[0]}"])

    def test_a_commemoration_may_be_kept_instead_of_a_holy_day(self):
        john, innocents, becket = "John, Apostle and Evangelist", "The Holy Innocents", "Thomas Becket"
        for alternates, tuesday, wednesday, thursday in (
            ((27,), innocents, ["David", becket], ["Wyclif"]),
            # The holy day moves to the next day, where another commemoration gives way to it.
            ((27, 29), becket, [innocents], ["Wyclif", "David"]),
            ((27, 28, 29), becket, [john], ["Wyclif", "David"]),
            ((27, 29, 30), becket, ["David"], [innocents, "Wyclif"]),  # The last day here: none to move to.
        ):
            with self.subTest(alternates=alternates):
                days = self.kept_from_saturday(*alternates)
                self.assertEqual([days[29][0], days[30][0], days[31][0]], [[tuesday], wednesday, thursday])
                self.assertEqual(
                    [(choice["name"], choice["selected"]) for choice in days[29][2]],
                    [(john if 28 in alternates else innocents, 29 not in alternates), (becket, 29 in alternates)],
                )
                # There is no eve of a feast on the day it was moved from.
                self.assertEqual(days[29][1], [tuesday])

    def test_no_commemoration_is_offered_instead_of_a_principal_feast(self):
        date = self.day(self.principal, self.becket, alternates=[MONDAY])
        self.assertEqual((date.primary.name, date.has_choice), ("A Principal Feast", False))

    def test_a_date_counts_only_when_the_day_has_a_choice(self):
        def year(number, alternates=()):
            choices = {26: False, 27: True, 28: datetime.date(2026, 12, 27) not in alternates}
            dates = {f"2026-12-{day}": SimpleNamespace(has_choice=choice) for day, choice in choices.items()}
            return SimpleNamespace(alternates=frozenset(alternates), dates=dates)

        with patch.object(calculations, "ChurchYear", year), self.settings(USE_CALENDAR_CACHE=False):
            for asked, counted in ((26, 28), (28,)), ((27, 28), (27,)), ((20,), ()):
                kept = calculations.church_year_from(2026, [datetime.date(2026, 12, day) for day in asked])
                self.assertEqual(sorted(day.day for day in kept.alternates), list(counted))

    def test_the_1979_calendar_has_no_part_in_these_rules(self):
        self.calendar.abbreviation = "TEC_BCP1979_LFF2006"
        date = self.day(self.john, self.innocents)
        self.assertIsNone(date.alternate_feast)
        self.assertFalse(hasattr(self.innocents, "observance_note"))

    def test_only_choices_near_the_days_asked_for_count(self):
        value = "2026-12-20,2026-12-21,2026-12-30,2026-12-31,2026-2-30,junk"
        self.assertEqual(alternates_near(value, MONDAY), [datetime.date(2026, 12, 21), datetime.date(2026, 12, 30)])
        self.assertEqual(alternates_near(None, MONDAY), [])

    def test_a_month_that_does_not_exist_has_no_days(self):
        response = self.client.get("/api/v1/calendar/2026-13")
        self.assertEqual((response.status_code, response.json()), (200, []))

    def transfer(self, *days):
        year = ChurchYear.__new__(ChurchYear)
        year.calendar = self.calendar
        year.dates = {day.date.isoformat(): day for day in days}
        year._transfer_commemorations()

    def tuesday_and_after(self, *next_feasts, season="Christmastide", next_season="Christmastide"):
        tuesday = self.day(self.innocents, self.becket, date=datetime.date(2026, 12, 29), season=season)
        return tuesday, self.day(*next_feasts, date=datetime.date(2026, 12, 30), season=next_season)

    def test_a_commemoration_gives_way_to_a_holy_day(self):
        tuesday, wednesday = self.tuesday_and_after()
        self.transfer(tuesday, wednesday)
        self.assertEqual(self.names(tuesday.all), ["The Holy Innocents", "FERIA"])
        self.assertEqual(self.names(wednesday.all), ["FERIA", "Thomas Becket"])
        self.assertEqual(self.becket.observance_note, "may be transferred from December 29th, the Holy Innocents")

    def test_a_commemoration_is_not_moved_in_advent_or_lent(self):
        for season, next_season in ("Advent", "Advent"), ("Lent", "Lent"), ("Season After Pentecost", "Advent"):
            with self.subTest(season=season):
                tuesday, wednesday = self.tuesday_and_after(season=season, next_season=next_season)
                self.transfer(tuesday, wednesday)
                tuesday.keep_one_feast()
                self.assertEqual(self.names(tuesday.all), ["The Holy Innocents", "FERIA"])
                self.assertEqual(self.names(wednesday.all), ["FERIA"])
                self.assertEqual(
                    [(choice["name"], choice["selected"]) for choice in tuesday.feast_choices],
                    [("The Holy Innocents", True), ("Thomas Becket", False)],
                )

    def test_a_commemoration_passes_over_another_holy_day(self):
        tuesday, wednesday = self.tuesday_and_after(self.john)
        thursday = self.day(date=datetime.date(2026, 12, 31))
        self.transfer(tuesday, wednesday, thursday)
        self.assertEqual(self.names(wednesday.all), ["John, Apostle and Evangelist", "FERIA"])
        self.assertEqual(self.names(thursday.all), ["FERIA", "Thomas Becket"])

    def test_a_commemoration_is_not_moved_into_or_past_fixed_propers(self):
        tuesday, wednesday = self.tuesday_and_after(self.privileged)
        self.transfer(tuesday, wednesday)
        self.assertIn("Thomas Becket", self.names(tuesday.all))
        self.assertFalse(tuesday.has_choice)
        self.assertFalse(hasattr(self.becket, "observance_note"))
