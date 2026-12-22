"""Choosing between the two feasts of a day (?feast=alternate)."""

import datetime
from types import SimpleNamespace
from unittest.mock import patch

from django.test import TestCase

from churchcal.calculations import CalendarDate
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
            ("FERIA", 7, False),
        )
        cls.ranks = {
            name: CommemorationRank.objects.create(
                name=name, formatted_name=name, precedence_rank=precedence, required=required, calendar=cls.calendar
            )
            for name, precedence, required in ranks
        }
        cls.john = cls.feast("John, Apostle and Evangelist", "HOLY_DAY", 27)
        cls.innocents = cls.feast("The Holy Innocents", "HOLY_DAY", 28)
        cls.principal = cls.feast("A Principal Feast", "PRINCIPAL_FEAST", 28)
        readings = {
            f"{office}_{field}": "1"
            for office in ("mp", "ep")
            for field in ("psalms", "reading_1", "reading_2", "reading_1_testament", "reading_2_testament")
        }
        StandardOfficeDay.objects.create(month=12, day=28, **readings)
        ThirtyDayPsalterDay.objects.create(day=28, mp_psalms="1", ep_psalms="2")
        cls.own_readings = HolyDayOfficeDay.objects.create(commemoration=cls.innocents, **readings)

    @classmethod
    def feast(cls, name, rank, day):
        return SanctoraleCommemoration.objects.create(
            name=name, rank=cls.ranks[rank], calendar=cls.calendar, color="white", month=12, day=day
        )

    def day(self, *feasts, season="Christmastide"):
        date = CalendarDate(MONDAY, self.calendar, SimpleNamespace(mass_year="B"))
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
                office = self.office(self.day(self.john, self.innocents), **query)
                self.assertEqual(office.date.primary.name, "John, Apostle and Evangelist")
                self.assertEqual(self.names(office.date.all), ["John, Apostle and Evangelist", "FERIA"])
                self.assertEqual(self.names(office.date.all_evening), ["John, Apostle and Evangelist", "FERIA"])
                self.assertEqual(
                    office.feast_choices,
                    [
                        {"value": "primary", "name": "John, Apostle and Evangelist", "selected": True},
                        {"value": "alternate", "name": "The Holy Innocents", "selected": False},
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
