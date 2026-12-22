"""Links to the lives of the saints (see churchcal/biography_links.py)."""

import json
from uuid import UUID

from django.test import SimpleTestCase, TestCase

from churchcal.api.serializer import CommemorationSerializer
from churchcal.biography_links import DATA_FILE, biography_links
from churchcal.models import SanctoraleCommemoration
from office.models import SettingOption

LAUD = "247ee656-c1da-4a77-8e3c-bb63e55494c1"


def commemoration(uuid):
    saint = SanctoraleCommemoration(name="A saint", month=1, day=10)
    saint.pk = UUID(uuid)
    return saint


class BiographyLinksTests(SimpleTestCase):
    def test_links_to_every_source_and_says_which_are_pdfs(self):
        links = biography_links(commemoration(LAUD))
        self.assertEqual(
            [(link["source"], link["pdf"]) for link in links],
            [
                ("Lesser Feasts and Fasts (Episcopal Church)", True),
                ("A Great Cloud of Witnesses (Episcopal Church)", True),
                ("For All the Saints (blog)", False),
                ("For All the Saints (Canada)", True),
            ],
        )
        self.assertTrue(links[0]["url"].endswith(".pdf#page=42"))
        self.assertTrue(links[2]["url"].startswith("https://forallsaints.wordpress.com/20"))

    def test_titles_the_lives_when_one_source_has_several(self):
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        lydia = next(entry for entry in data["commemorations"] if entry["name"].startswith("Lydia"))
        links = biography_links(commemoration(lydia["uuid"]))
        self.assertEqual([link["title"] for link in links], ["Lydia", "Dorcas", "Phoebe", "", ""])

    def test_a_copy_keeps_the_links_of_its_original(self):
        moved = commemoration(LAUD).copy()
        self.assertIsNone(moved.pk)
        self.assertEqual(len(CommemorationSerializer().get_biography_links(moved)), 4)

    def test_no_links_when_no_source_has_it(self):
        self.assertEqual(biography_links(commemoration("00000000-0000-4000-8000-000000000000")), [])


class BiographyLinksSettingTests(TestCase):
    def test_the_option_comes_before_off(self):
        options = SettingOption.objects.filter(setting__name="commemoration_info").order_by("order")
        self.assertEqual(
            list(options.values_list("value", flat=True)), ["full_hagiography", "wikipedia", "biography_links", "off"]
        )
