from datetime import date
from types import SimpleNamespace

from django.test import SimpleTestCase

from office.canticles import EP2, REC2011CanticleTable, S7, S9


def weekday(day, season):
    rank = SimpleNamespace(precedence_rank=7, name="FERIA")
    return SimpleNamespace(date=day, season=SimpleNamespace(name=season), primary=SimpleNamespace(rank=rank))


class SeasonalPsalmCanticleTests(SimpleTestCase):
    """The seasonal rotation never says a psalm canticle on an evening that appoints the same psalm."""

    def ep2(self, day, season, ep_psalms):
        return REC2011CanticleTable().get_ep_canticle_2(weekday(day, season), SimpleNamespace(ep_psalms=ep_psalms))

    def test_cantate_domino_in_eastertide(self):
        self.assertEqual(self.ep2(date(2025, 5, 6), "Eastertide", "119:25-48"), S7)

    def test_nunc_dimittis_when_psalm_98_is_appointed(self):
        # Day 19 of the thirty-day psalter appoints Psalms 98-101 in the evening.
        self.assertEqual(self.ep2(date(2025, 5, 19), "Eastertide", "102"), (EP2, S7))
        # The sixty-day psalter appoints Psalms 97 and 98 on the evening of April 10.
        self.assertEqual(self.ep2(date(2024, 4, 10), "Eastertide", "97,98"), (S7, EP2))
        # Both psalters at once (a stand-in day).
        self.assertEqual(self.ep2(date(2024, 4, 19), "Christmastide", "97,98"), EP2)

    def test_deus_misereatur_still_gives_way_to_psalm_67(self):
        self.assertEqual(self.ep2(date(2025, 7, 15), "Season After Pentecost", "71"), S9)
        self.assertEqual(self.ep2(date(2025, 8, 12), "Season After Pentecost", "71"), (EP2, S9))
        self.assertEqual(self.ep2(date(2025, 7, 24), "Season After Pentecost", "65,67"), (S9, EP2))

    def test_alternative_psalms(self):
        self.assertEqual(self.ep2(date(2025, 5, 6), "Eastertide", "96 or 98"), (S7, EP2))
