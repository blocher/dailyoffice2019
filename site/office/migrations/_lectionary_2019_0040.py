"""Corrections of the stored 2019 lectionaries to the printed book, for migration 0040.

Each one changes only rows that still hold the wrong value, so an empty or
already corrected database is left as it is. Like 0033, this uses no network
and no runtime models: the text of a new citation is cut from passages already
stored, so that no reading is blank until import_scripture is next run. A
translation whose text can't be cut is left empty, and falls back as usual.
"""

import re
import uuid

from bs4 import BeautifulSoup

from office.migrations._alternate_readings_0033 import TRANSLATIONS, present

CALENDAR = "ACNA_BCP2019"

# The Daily Office Lectionary (pp. 738-763): day, field, as stored, as printed.
DAYS = [
    (3, 19, "ep_reading_2", "Matt 1:18-24", "Matthew 1:18-25"),
    (4, 2, "mp_reading_1_abbreviated", "Exodus 40:1, 16-38", "Exodus 40:1-2, 16-38"),
    (9, 19, "mp_reading_1_abbreviated", None, "I Kings 10:1-13, 23-29"),
    (10, 31, "mp_psalms", "1,2", "2"),
    (12, 25, "mp_reading_1", "Isaiah 9:1-8", "Isaiah 9:1-7"),
    (12, 26, "mp_reading_1", "Acts 6:8-7:6", "Acts 6:8-7:6, 7:17-41, 44-60"),
]

# The 60-day psalter in the same table. As stored, the end of Psalm 18 is never
# read and Psalm 37 is divided a verse late. The others only name verses past
# the end of their psalms.
PSALMS = {
    "18:21-50": "18:21-52",
    "37:1-18": "37:1-17",
    "37:19-42": "37:18-41",
    "69:19-38": "69:19-37",
    "89:19-52": "89:19-51",
    "105:23-45": "105:23-44",
    "106:19-48": "106:19-46",
}

# The Sunday, Holy Day and Commemoration Lectionary (pp. 716-733): service (or
# any), as stored, as printed. The psalms follow the fifth printing, which reads
# Psalm 22 a verse further and numbers the other two as the book's own psalter.
CITATIONS = [
    (None, "Acts 6:1-9, 7:2-2", "Acts 6:1-9, 7:2, 51-60"),
    ("Liturgy of the Word", "Psalms 22:1-21", "Psalms 22:1-22"),
    (None, "Psalms 33:1-8, 18-22", "Psalms 33:1-8, 17-21"),
    (None, "Psalms 71:17-24", "Psalms 71:16-23"),
]

# Lessons stored under another day: the day that has them, their own, which.
MOVED = [
    (
        "Peter and Paul, Apostles",
        "Conversion of Paul the Apostle",
        ["Acts 26:9-21", "Psalms 67", "Galatians 1:11-24", "Matthew 10:16-25"],
    ),
    (
        "The Beheading of John the Baptist",
        "The Nativity of John the Baptist",
        ["Isaiah 40:1-11", "Psalms 85:7-13", "Acts 13:14-26", "Luke 1:57-80"],
    ),
    (
        "The Seventh Sunday of Epiphany",
        "The Eighth Sunday of Epiphany",
        ["Isaiah 49:8-23", "Psalms 62", "I Corinthians 4:1-13", "Matthew 6:24-34"]
        + ["Hosea 2:14-23", "Psalms 103", "II Corinthians 3:4-18", "Mark 2:18-22"]
        + ["Jeremiah 7:1-15", "Psalms 92", "I Corinthians 15:50-58", "Luke 6:39-49"],
    ),
]

# Where to find the text of the new citations that production doesn't store yet:
# passages, and the verses to keep of each (chapter, first, last), or None for all.
TEXTS = {
    "Acts 6:1-9, 7:2, 51-60": [("Acts 6:1-9, 7:2-2", None), ("Acts 7:35-8:3", [(7, 51, 60)])],
    "Acts 6:8-7:6, 7:17-41, 44-60": [
        ("Acts 6:8-7:6", None),
        ("Acts 7:17-34", None),
        ("Acts 7:35-8:3", [(7, 35, 41), (7, 44, 60)]),
    ],
    "Exodus 40:1-2, 16-38": [("Exodus 40", [(40, 1, 2), (40, 16, 38)])],
    "I Kings 10:1-13, 23-29": [("I Kings 10", [(10, 1, 13), (10, 23, 29)])],
}
SEASONS = ["Spring", "Summer", "Autumn", "Winter"]


def same(citation, other):
    return (citation or "").replace(" ", "") == (other or "").replace(" ", "")


def cut(html, chapter, ranges):
    """The verses in the ranges, of a stored passage that begins in the chapter.

    Bible Gateway marks its verses with a class ("Acts-7-35"). The ESV files
    and the Si Gao tables only number them. What comes before a verse without
    being marked (a heading, or the number of its chapter) belongs to it.
    """
    soup = BeautifulSoup(html, "html.parser")
    marked = bool(soup.select("span.text"))
    verse, verses, waiting = None, [], []
    for node in soup.descendants:
        if node.name not in (None, "br"):
            continue
        waiting.append(node)
        if marked:
            marks = (re.search(r"-(\d+)-(\d+)$", " ".join(tag.get("class") or [])) for tag in node.parents)
            verse = next((tuple(map(int, mark.groups())) for mark in marks if mark), None)
            if not verse:
                continue
        elif node.find_parent("sup") and node.strip().isdigit():
            if verse and int(node) <= verse[1]:
                chapter += 1
            verse = (chapter, int(node))
        elif len(waiting) > 1 or node.find_parent(re.compile(r"^h\d$")):
            continue
        verses += [(other, verse) for other in waiting]
        waiting = []
    wanted = {(chapter, verse) for chapter, first, last in ranges for verse in range(first, last + 1)}
    if not wanted <= {verse for _, verse in verses}:
        raise ValueError("not every verse is marked")
    for node in [*waiting, *(node for node, verse in verses if verse not in wanted)]:
        node.extract()
    for tag in reversed(soup.find_all()):
        if tag.name != "br" and not tag.get_text(strip=True):
            tag.decompose()
    return str(soup).strip()


def psalm(verses, citation):
    """The verses of a citation ("Psalms 33:1-8, 17-21") in the form import_mass_readings stores them."""
    number, portions = re.match(r"Psalms (\d+):(.+)", citation).groups()
    ranges = [tuple(map(int, portion.split("-"))) for portion in portions.split(",")]
    verses = list(verses.filter(psalm__number=number).select_related("psalm").order_by("number"))
    html = f"<div class='psalm'><h3>Psalm {number}:{portions}</h3>"
    if verses and verses[0].psalm.latin_title:
        html += f"<h4>{verses[0].psalm.latin_title}</h4>"
    for verse in verses:
        if any(first <= verse.number <= last for first, last in ranges):
            html += (
                f"<p class='hanging-indent'><sup class='versenum'>{verse.number}</sup> {verse.first_half}"
                f"<span class='asterisk'>*</span> </p><p class='indent'><strong>{verse.second_half}</strong></p>"
            )
    return html + "</div>"


def forward(apps, schema_editor):
    def rows(app, model):
        return apps.get_model(app, model).objects.using(schema_editor.connection.alias)

    scriptures = rows("office", "Scripture")
    days = rows("office", "StandardOfficeDay")
    commemorations = rows("churchcal", "Commemoration").filter(calendar__abbreviation=CALENDAR)
    lessons = rows("churchcal", "MassReading").filter(calendar__abbreviation=CALENDAR)

    def scripture(passage):
        """The stored passage. A new one is made, with what text there is for it."""
        stored = scriptures.filter(passage=passage).first()
        if stored:
            return stored
        texts = {}
        parts = [(scriptures.filter(passage=part).first(), ranges) for part, ranges in TEXTS.get(passage, [])]
        for name in TRANSLATIONS if parts else ():
            sources = [(source and getattr(source, name), source, ranges) for source, ranges in parts]
            if not all(present(html) for html, _, _ in sources):
                continue
            try:
                texts[name] = " ".join(
                    cut(html, int(re.search(r"(\d+)(:|$)", source.passage)[1]), ranges) if ranges else html
                    for html, source, ranges in sources
                )
            except ValueError:
                continue
        return scriptures.create(passage=passage, **texts)

    changed = 0
    for month, day, field, stored, printed in DAYS:
        for row in days.filter(month=month, day=day):
            if same(getattr(row, field), stored):
                if "reading" in field:
                    scripture(printed)
                changed += days.filter(pk=row.pk).update(**{field: printed})
    for stored, printed in PSALMS.items():
        for field in ("mp_psalms", "ep_psalms"):
            changed += days.filter(**{field: stored}).update(**{field: printed})

    for lesson in lessons.defer("long_text", "short_text"):
        for service, stored, printed in CITATIONS:
            for length in ("long", "short"):
                if same(getattr(lesson, f"{length}_citation"), stored) and service in (None, lesson.service):
                    text = scripture(printed)
                    html = psalm(rows("psalter", "PsalmVerse"), printed) if "Psalms" in printed else text.esv
                    values = {"citation": printed, "scripture": text, "text": html}
                    values = {f"{length}_{name}": value for name, value in values.items()}
                    changed += lessons.filter(pk=lesson.pk).update(**values)

    def named(name):
        return commemorations.filter(name=name).first()

    for other, own, citations in MOVED:
        own = named(own)
        if own and not lessons.filter(commemoration=own).exists():
            misplaced = lessons.filter(commemoration__name=other, long_citation__in=citations)
            changed += misplaced.update(commemoration=own)

    # The Ember Saturdays have no first lesson of their first set: the Friday's.
    for season in SEASONS:
        friday, saturday = (named(f"Ember Day ({season} {day})") for day in ("Friday", "Saturday"))
        first = lessons.filter(commemoration=friday, service="I", reading_number=1).first()
        following = lessons.filter(commemoration=saturday, service="I").order_by("reading_number").first()
        if friday and saturday and first and following and following.reading_number > 1:
            first.pk, first.commemoration = uuid.uuid4(), saturday
            first.abbreviation, first.order = following.abbreviation, following.order
            first.save(force_insert=True, using=schema_editor.connection.alias)
            changed += 1

    if changed:
        # Devices refresh the days they keep for offline use (see offline_content.py).
        rows("office", "ContentChange").create(note="Corrected the 2019 lectionaries")
