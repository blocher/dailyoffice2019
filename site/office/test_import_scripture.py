from django.test import SimpleTestCase

from office.management.commands.import_scripture import Command


class ImportPassageTests(SimpleTestCase):
    def test_each_part_keeps_its_chapter(self):
        cases = {
            "Joshua 4:19-5:1, 10-15": ["Joshua 4:19-5:1", "Joshua 5:10-15"],
            "Amos 1:1-5, 13-2:8": ["Amos 1:1-5", "Amos 1:13-2:8"],
            "Job 32:1-10, 19-33:1, 19-28": ["Job 32:1-10", "Job 32:19-33:1", "Job 33:19-28"],
            "I Kings 5:1-6:1, 7": ["I Kings 5:1-6:1", "I Kings 6:7"],
            "Galatians 3:23-29, 4:4-7": ["Galatians 3:23-29", "Galatians 4:4-7"],
            "Jude 1-4, 17-25": ["Jude 1-4", "Jude 17-25"],
            "Isaiah 1:1-9": ["Isaiah 1:1-9"],
        }
        for passage, parts in cases.items():
            self.assertEqual(Command().break_apart_passages(passage), parts, passage)
