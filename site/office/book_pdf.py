"""Lay out the same offices and readings used by the app as a printable book."""

import re
from datetime import timedelta
from functools import lru_cache
from pathlib import Path
from types import SimpleNamespace
from xml.sax.saxutils import escape

from bs4 import BeautifulSoup, Comment, NavigableString, Tag
from django.conf import settings
from django.utils import formats, translation
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Flowable, PageBreak, Paragraph, SimpleDocTemplate, Spacer

from churchcal.calculations import get_church_year
from churchcal.utils import advent
from office.api.translations import translate
from office.api.views.index import (
    Compline,
    EveningPrayer,
    FamilyCloseOfDayPrayer,
    FamilyEarlyEveningPrayer,
    FamilyMiddayPrayer,
    FamilyMorningPrayer,
    MiddayPrayer,
    MorningPrayer,
    Readings,
    ReadingsSerializer,
    Settings,
)
from office.models import Scripture

BOOK_NAMES = {"office": "Daily Office", "family": "Family Prayer", "readings": "Readings"}
DAILY_OFFICES = {
    "morning_prayer": MorningPrayer,
    "midday_prayer": MiddayPrayer,
    "evening_prayer": EveningPrayer,
    "compline": Compline,
}
FAMILY_OFFICES = (FamilyMorningPrayer, FamilyMiddayPrayer, FamilyEarlyEveningPrayer, FamilyCloseOfDayPrayer)
DATE_LOCALES = {
    "spanish": ("es", r"l, j \d\e F \d\e Y"),
    "chinese-simplified": ("zh-hans", "Y年n月j日 l"),
    "chinese-traditional": ("zh-hant", "Y年n月j日 l"),
}
CJK = re.compile(r"[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef\U00020000-\U000323af]")
SMALL_CAPITALS = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ"
SMALL_CAP_RUN = re.compile(f"[{SMALL_CAPITALS}]+")
SMALL_CAP_LETTERS = str.maketrans(SMALL_CAPITALS, "ABCDEFGHIJKLMNOPQRSTUVWYZ")
OMITTED_TAGS = {"audio", "button", "iframe", "img", "script", "style", "video"}
BLOCK_TAGS = {"blockquote", "div", "section", "article", "p", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6"}
INLINE_TAGS = {"b": "b", "strong": "b", "i": "i", "em": "i", "sup": "super", "sub": "sub"}


@lru_cache(maxsize=1)
def register_fonts():
    office = Path(settings.BASE_DIR) / "office"
    fonts = office / "src/office/css/fonts"
    caslon_characters = []
    for name, variant in (
        ("Caslon", "Regular"),
        ("CaslonItalic", "Italic"),
        ("CaslonSemibold", "Semibold"),
        ("CaslonSemiboldItalic", "SemiboldItalic"),
    ):
        font = TTFont(name, str(fonts / f"ACaslonPro-{variant}.ttf"))
        pdfmetrics.registerFont(font)
        caslon_characters.append(set(font.face.charToGlyph))
    pdfmetrics.registerFontFamily(
        "Caslon", normal="Caslon", bold="CaslonSemibold", italic="CaslonItalic", boldItalic="CaslonSemiboldItalic"
    )
    # Embedded fallback for Chinese and punctuation absent from the Caslon files.
    name = "DroidFallback"
    fallback = TTFont(name, str(office / "fonts/DroidSansFallbackFull.ttf"))
    pdfmetrics.registerFont(fallback)
    pdfmetrics.registerFontFamily(name, normal=name, bold=name, italic=name, boldItalic=name)
    missing = set(fallback.face.charToGlyph).difference(set.intersection(*caslon_characters))
    return re.compile("[" + re.escape("".join(chr(code) for code in missing if code > 127)) + "]+")


BODY = ParagraphStyle("Body", fontName="Caslon", fontSize=12, leading=16, spaceAfter=2)
STYLES = {
    "date": ParagraphStyle("Date", parent=BODY, fontSize=32, leading=39, alignment=TA_CENTER),
    "title": ParagraphStyle(
        "Title", parent=BODY, fontSize=23, leading=29, alignment=TA_CENTER, spaceAfter=18, keepWithNext=True
    ),
    "heading": ParagraphStyle(
        "Heading", parent=BODY, fontSize=13, leading=17, alignment=TA_CENTER, spaceBefore=12, keepWithNext=True
    ),
    "subheading": ParagraphStyle(
        "Subheading", parent=BODY, fontSize=11, leading=14, alignment=TA_CENTER, spaceBefore=5, keepWithNext=True
    ),
    "citation": ParagraphStyle(
        "Citation", parent=BODY, fontSize=10, leading=13, alignment=TA_RIGHT, keepWithNext=True
    ),
    "rubric": ParagraphStyle("Rubric", parent=BODY, fontSize=10, leading=13, spaceBefore=3, spaceAfter=5),
    "prose": ParagraphStyle("Prose", parent=BODY, spaceAfter=7),
    "indent": ParagraphStyle("Indent", parent=BODY, leftIndent=12),
    "hangingIndent": ParagraphStyle("Hanging", parent=BODY, leftIndent=12, firstLineIndent=-12),
}


def paragraph(markup, kind, *, extra_space=False):
    style = STYLES.get(kind, BODY)
    if CJK.search(markup):
        style = style.clone(f"{style.name} Chinese", wordWrap="CJK")
    if extra_space:
        style = style.clone(f"{style.name} Spaced", spaceBefore=8)
    if kind in {"rubric", "subheading"}:
        markup = f"<i>{markup}</i>"
    markup = SMALL_CAP_RUN.sub(
        lambda run: f'<font size="{style.fontSize * 0.78:g}">{run[0].translate(SMALL_CAP_LETTERS)}</font>', markup
    )
    markup = register_fonts().sub(lambda run: f'<font name="DroidFallback">{run[0]}</font>', markup)
    return Paragraph(markup, style)


def small_caps(text, size):
    return "".join(
        f'<font size="{size}">{escape(part.upper())}</font>' if part.islower() else escape(part)
        for part in re.findall(r"[^a-zà-ÿ]+|[a-zà-ÿ]+", text)
    )


def inline_markup(node):
    if isinstance(node, Comment):
        return ""
    if isinstance(node, NavigableString):
        return escape(str(node).replace("\xa0", " "))
    if not isinstance(node, Tag) or node.name in OMITTED_TAGS:
        return ""
    if node.name == "br":
        return "<br/>"
    content = "".join(map(inline_markup, node.children))
    tag = INLINE_TAGS.get(node.name)
    return f"<{tag}>{content}</{tag}>" if tag else content


def html_paragraphs(markup, *, hide_reading_headings=False):
    def walk(node, in_psalm=False):
        inline = []
        for child in node.children:
            if not isinstance(child, Tag) or child.name not in BLOCK_TAGS:
                inline.append(inline_markup(child))
                continue
            text = "".join(inline).strip()
            if text:
                yield paragraph(text, "prose")
            inline.clear()
            classes = child.get("class", [])
            if child.name in {"p", "h1", "h2", "h3", "h4", "h5", "h6"} and not child.find(list(BLOCK_TAGS)):
                text = inline_markup(child).strip()
                if not text:
                    continue
                if child.name.startswith("h"):
                    if hide_reading_headings and child.name in {"h3", "h4"} and not in_psalm:
                        continue
                    kind = "subheading" if child.name == "h4" else "heading"
                elif "rubric" in classes:
                    kind = "rubric"
                elif "hangingIndent" in classes or "hanging-indent" in classes:
                    kind = "hangingIndent"
                elif "indent" in classes:
                    kind = "indent"
                else:
                    kind = "body" if in_psalm else "prose"
                yield paragraph(text, kind)
            else:
                yield from walk(child, in_psalm or "psalm" in classes)
        text = "".join(inline).strip()
        if text:
            yield paragraph(text, "prose")

    yield from walk(BeautifulSoup(markup, "html.parser"))


def office_paragraphs(office):
    language = office.settings.get("display_language", "english")
    for module in office.get_modules():
        for line in module.json["lines"] or []:
            kind = line["line_type"]
            if kind == "speaker":
                continue
            if kind == "spacer":
                yield Spacer(1, 7)
                continue
            if kind in {"html", "audio"}:
                yield from html_paragraphs(line["content"])
                continue
            text = escape(line["content"])
            if kind in {"heading", "citation"}:
                text = small_caps(line["content"], 10 if kind == "heading" else 8)
            if line.get("preface"):
                text = f"<super>{escape(str(line['preface']))}</super> {text}"
            if kind.startswith("congregation"):
                text = f"<b>{text}</b>"
            if kind.endswith("_dialogue"):
                speaker = "People" if kind == "congregation_dialogue" else "Officiant"
                text = f'<font size="9"><i>{escape(translate(speaker, language))}</i></font>  {text}'
            kind = line.get("indented") or kind
            yield paragraph(text, kind, extra_space=line.get("extra_space_before", False))


def reading_sections(calendar_day, book_settings, preferences):
    day = calendar_day.date
    language = book_settings.get("display_language", "english")
    readings = Readings(
        None,
        day.year,
        day.month,
        day.day,
        Scripture.normalize_bible_translation(
            preferences.get("translation") or book_settings.get("bible_translation")
        ),
        preferences.get("psalms") or book_settings["language_style"],
        preferences.get("style") or book_settings["psalm_style"],
        office_settings=book_settings,
        calendar_day=calendar_day,
    )
    cycle = str(preferences.get("cycle") or book_settings["psalter"])
    for title, service in ReadingsSerializer().get_services(readings).items():

        def passages(service=service):
            for style, key in (("Contemporary", "collects"), ("Traditional", "traditional_collects")):
                for collect in service[key]:
                    yield paragraph(small_caps(f"Collect ({style})", 10), "heading")
                    yield from html_paragraphs(collect or "")
            for item in service["readings"]:
                reading = item["full"]
                if reading["cycle"] is not None and str(reading["cycle"]) != cycle:
                    continue
                yield paragraph(small_caps(translate(reading["name"], language), 10), "heading")
                yield paragraph(escape(reading["citation"]), "subheading")
                yield from html_paragraphs(reading["text"] or "", hide_reading_headings=True)

        yield title, passages()


def office_sections(calendar_day, offices):
    day = calendar_day.date
    for office_class, office_settings in offices:
        office = office_class(
            None, day.year, day.month, day.day, office_settings=office_settings, calendar_day=calendar_day
        )
        yield office.name, office_paragraphs(office)


class BookDocument(SimpleDocTemplate):
    """Feed one day at a time to Platypus to bound layout memory."""

    def __init__(self, target, days, **kwargs):
        super().__init__(target, **kwargs)
        self.days = iter(days)
        self.next_day = Flowable()

    def handle_flowable(self, flowables):
        if flowables[0] is self.next_day:
            flowables[:] = next(self.days, [])
            if not flowables:
                return
            flowables.append(self.next_day)
        super().handle_flowable(flowables)

    def afterFlowable(self, flowable):
        if bookmark := getattr(flowable, "book_outline", None):
            key, label, level = bookmark
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(label, key, level=level, closed=True)


def book_pages(start, end, language, sections, progress):
    locale, date_format = DATE_LOCALES.get(language, ("en", "l, F j, Y"))
    day = start
    while day <= end:
        with translation.override(locale):
            label = formats.date_format(day, date_format)
        divider = paragraph(escape(label), "date")
        divider.book_outline = (day.isoformat(), label, 0)
        pages = [] if day == start else [PageBreak()]
        pages.extend((Spacer(1, 230), divider))
        for index, (title, content) in enumerate(sections(day)):
            title = BeautifulSoup(translate(title, language), "html.parser").get_text()
            heading = paragraph(small_caps(title, 17), "title")
            heading.book_outline = (f"{day.isoformat()}-{index}", title, 1)
            pages.extend((PageBreak(), heading, *content))
        yield pages
        progress((day - start).days + 1)
        day += timedelta(days=1)


def build_book(target, start, end, kind, scope, query, collects, reading_preferences, progress):
    register_fonts()
    book_settings = Settings(SimpleNamespace(query_params=query))
    language = book_settings.get("display_language", "english")
    # The calendar is shared by services on a date and built at most twice,
    # even when Django's cross-request calendar cache is disabled.
    advent_start = advent(start.year)
    church_years = {}

    def calendar_day(day):
        key = day >= advent_start
        date_string = day.isoformat()
        if key not in church_years:
            church_years[key] = get_church_year(date_string)
        return church_years[key].get_date(date_string)

    if kind == "readings":

        def sections(day):
            return reading_sections(calendar_day(day), book_settings, reading_preferences)

    else:
        if kind == "family":
            offices = [(office_class, book_settings) for office_class in FAMILY_OFFICES]
        else:
            offices = []
            for key, office_class in DAILY_OFFICES.items():
                if scope == "morning_evening" and key not in {"morning_prayer", "evening_prayer"}:
                    continue
                office_settings = dict(book_settings)
                office_settings["extra_collects"] = book_settings._get_extra_collects(
                    SimpleNamespace(query_params={"extra_collects": collects.get(key, "")})
                )
                offices.append((office_class, office_settings))

        def sections(day):
            return office_sections(calendar_day(day), offices)

    document = BookDocument(
        target,
        book_pages(start, end, language, sections, progress),
        pagesize=letter,
        title=f"{BOOK_NAMES[kind]} {start.year}",
        author="Daily Office 2019",
    )
    document.build([document.next_day])
