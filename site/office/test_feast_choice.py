"""Holy days that meet: the choice between two (?feast=alternate), and what is transferred (BCP 2019, pages 687-690)."""

import datetime
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch

from django.test import TestCase

from churchcal.calculations import MAY_BE_OBSERVED_ON_SUNDAY, CalendarDate, ChurchYear
from churchcal.models import Calendar, CommemorationRank, SanctoraleCommemoration
from office.api.views.index import Office
from office.models import HolyDayOfficeDay, StandardOfficeDay, ThirtyDayPsalterDay

MONDAY = datetime.date(2026, 12, 28)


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

    def day(self, *feasts, season="Christmastide", date=MONDAY):
        date = CalendarDate(date, self.calendar, SimpleNamespace(mass_year="B"))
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
            return Office(SimpleNamespace(query_params=query), 2026, 12, 28)

    def test_the_calendars_own_feast_is_kept_by_default(self):
        for query in ({}, {"feast": "primary"}, {"feast": "nonsense"}):
            with self.subTest(query=query):
                # Each day marks the feasts it moves, so each needs its own.
                office = self.office(self.day(deepcopy(self.john), deepcopy(self.innocents)), **query)
                self.assertEqual(office.date.primary.name, "John, Apostle and Evangelist")
                self.assertEqual(self.names(office.date.all), ["John, Apostle and Evangelist", "FERIA"])
                self.assertEqual(self.names(office.date.all_evening), ["John, Apostle and Evangelist", "FERIA"])
                self.assertEqual(
                    office.feast_choices,
                    [
                        {"value": "primary", "name": "John, Apostle and Evangelist", "note": "", "selected": True},
                        {"value": "alternate", "name": "The Holy Innocents", "note": "", "selected": False},
                    ],
                )

    def test_the_alternate_is_kept_as_the_holy_day_it_is(self):
        office = self.office(self.day(self.john, self.innocents), feast="alternate")
        for kept in (office.date.primary, office.date.primary_evening):
            self.assertEqual(kept.name, "The Holy Innocents")
            self.assertEqual(kept.rank.name, "HOLY_DAY")
            self.assertEqual(kept.pk, self.innocents.pk)
        self.assertEqual(office.office_readings, self.own_readings)
        self.assertEqual(self.names(office.date.all), ["The Holy Innocents", "FERIA"])
        self.assertEqual(self.names(office.date.all_evening), ["The Holy Innocents", "FERIA"])
        # The choices keep their order, so the reader can go back.
        self.assertEqual(
            [(choice["value"], choice["selected"]) for choice in office.feast_choices],
            [("primary", False), ("alternate", True)],
        )

    def test_days_without_a_choice_ignore_the_parameter(self):
        days = {
            "one feast": self.day(self.john),
            "principal feast": self.day(self.principal, self.innocents),
            "season without alternates": self.day(self.john, self.innocents, season="Lent"),
        }
        for label, date in days.items():
            with self.subTest(label):
                primary = date.primary
                office = self.office(date, feast="alternate")
                self.assertIs(office.date.primary, primary)
                self.assertEqual(office.feast_choices, [])

    def test_a_holy_day_on_a_sunday_may_be_kept_or_is_transferred(self):
        date = self.day(self.sunday, self.john, date=MONDAY - datetime.timedelta(days=1))
        self.assertEqual(date.alternate_feast.observance_note, MAY_BE_OBSERVED_ON_SUNDAY)
        note = "transferred from December 27th, the First Sunday of Christmas"
        self.assertEqual(self.john.observance_note, note)
        # Moved again, it is still transferred from its own day.
        self.day(self.innocents, self.john)
        self.assertEqual(self.john.observance_note, note)
        self.assertEqual(
            [choice["note"] for choice in self.office(date).feast_choices], ["", MAY_BE_OBSERVED_ON_SUNDAY]
        )

    def transfer(self, *days):
        year = ChurchYear.__new__(ChurchYear)
        year.calendar = self.calendar
        year.dates = {day.date.isoformat(): day for day in days}
        year._transfer_commemorations()

    def tuesday_and_after(self, *next_feasts):
        tuesday = self.day(self.innocents, self.becket, date=datetime.date(2026, 12, 29))
        return tuesday, self.day(*next_feasts, date=datetime.date(2026, 12, 30))

    def test_a_commemoration_gives_way_to_a_holy_day(self):
        tuesday, wednesday = self.tuesday_and_after()
        self.transfer(tuesday, wednesday)
        self.assertEqual(self.names(tuesday.all), ["The Holy Innocents", "FERIA"])
        self.assertEqual(self.names(wednesday.all), ["FERIA", "Thomas Becket"])
        self.assertEqual(self.becket.observance_note, "may be transferred from December 29th, the Holy Innocents")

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
        self.assertFalse(hasattr(self.becket, "observance_note"))
