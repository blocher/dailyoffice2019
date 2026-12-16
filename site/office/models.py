import datetime
import re
from functools import cached_property

from bs4 import BeautifulSoup
from django.core.exceptions import ValidationError
from django.core.validators import RegexValidator
from django.db import models
from django_ckeditor_5.fields import CKEditor5Field

from churchcal.base_models import BaseModel
from churchcal.models import Commemoration, Proper, Common, SanctoraleCommemoration
from office.utils import passage_to_citation


class OfficeDay(BaseModel):
    TESTAMENTS = (("OT", "Old Testament"), ("DC", "Deuterocanon"), ("AP", "Apocrypha"), ("NT", "New Testament"))

    holy_day_name = models.CharField(max_length=255, null=True, blank=True)
    mp_psalms = models.CharField(max_length=255)
    mp_reading_1 = models.CharField(max_length=255)
    mp_reading_1_testament = models.CharField(max_length=2, choices=TESTAMENTS)
    mp_reading_1_text = models.TextField(blank=True, null=True)
    mp_reading_1_abbreviated = models.CharField(max_length=255, null=True, blank=True)
    mp_reading_1_abbreviated_text = models.TextField(blank=True, null=True)
    mp_reading_2 = models.CharField(max_length=255)
    mp_reading_2_testament = models.CharField(max_length=2, choices=TESTAMENTS)
    mp_reading_2_text = models.TextField(blank=True, null=True)
    ep_psalms = models.CharField(max_length=255)
    ep_reading_1 = models.CharField(max_length=255)
    ep_reading_1_text = models.TextField(blank=True, null=True)
    ep_reading_1_testament = models.CharField(max_length=2, choices=TESTAMENTS)
    ep_reading_1_abbreviated = models.CharField(max_length=255, null=True, blank=True)
    ep_reading_1_abbreviated_text = models.TextField(blank=True, null=True)
    ep_reading_2 = models.CharField(max_length=255)
    ep_reading_2_testament = models.CharField(max_length=2, choices=TESTAMENTS)
    ep_reading_2_text = models.TextField(blank=True, null=True)

    @cached_property
    def readings(self):
        passages = Scripture.objects.filter(
            passage__in=[
                self.mp_reading_1,
                self.mp_reading_1_abbreviated,
                self.mp_reading_2,
                self.ep_reading_1,
                self.ep_reading_1_abbreviated,
                self.ep_reading_2,
            ]
        ).all()
        return {passage.passage: passage for passage in passages if passage}

    # Fallback translations for versions that don't include deuterocanonical books
    TRANSLATION_FALLBACKS = {
        "cuvs": "znsigao",
        "cuv": "sigao",
        "esv": "nrsvce",
        "niv": "nrsvce",
        "nasb": "nrsvce",
        "sigao": "nrsvce",
        "znsigao": "nrsvce",
        "nvi": "nrsvce",
        "rv1960": "nvi",
    }

    def passage_to_text(self, attribute, translation="esv"):
        translation = Scripture.normalize_bible_translation(translation)
        passage = getattr(self, attribute)
        if not passage and "_abbreviated" in attribute:
            attribute = attribute.replace("_abbreviated", "")
            passage = getattr(self, attribute)
        try:
            result = getattr(self.readings[passage], translation)
            if not result or result.strip() in ["", "-"]:
                fallback = self.TRANSLATION_FALLBACKS.get(translation, "nrsvce")
                result = getattr(self.readings[passage], fallback, None)
            if not result or result.strip() in ["", "-"]:
                result = self.readings[passage].nrsvce
            return result
        except (KeyError, AttributeError):
            return None

    def __getattribute__(self, attrname):
        value = super().__getattribute__(attrname)
        try:
            return value.replace("<h3>", "<h3 class='reading-heading off'>")
        except (AttributeError, TypeError):
            return value


class StandardOfficeDay(OfficeDay):
    month = models.IntegerField()
    day = models.IntegerField()


class HolyDayOfficeDay(OfficeDay):
    commemoration = models.ForeignKey(Commemoration, on_delete=models.CASCADE)
    order = models.PositiveSmallIntegerField(default=0)


class ThirtyDayPsalterDay(BaseModel):
    day = models.IntegerField()
    mp_psalms = models.CharField(max_length=255)
    ep_psalms = models.CharField(max_length=255)

    def psalm_string_to_list(self, psalms):
        return psalms.split(psalms)

    def get_mp_pslams(self):
        return self.psalm_string_to_list(self.mp_psalms)

    def get_ep_pslams(self):
        return self.psalm_string_to_list(self.ep_psalms)


class AboutItem(BaseModel):
    question = models.CharField(max_length=4000)
    answer = CKEditor5Field()
    app_mode = models.BooleanField(default=True)
    web_mode = models.BooleanField(default=True)
    order = models.PositiveSmallIntegerField()

    def save(self, *args, **kwargs):
        return super().save(*args, **kwargs)

    @property
    def question_for_web(self):
        if self.mode == "app":
            return None
        return self.question.replace("{medium}", "site")

    @property
    def answer_for_web(self):
        if self.mode == "app":
            return None
        return self.answer.replace("{medium}", "site")

    @property
    def question_for_app(self):
        if self.mode == "web":
            return None
        return self.question.replace("{medium}", "app")

    @property
    def answer_for_app(self):
        if self.mode == "web":
            return None
        return self.answer.replace("{medium}", "app")

    def mode(self):
        if self.web_mode and self.app_mode:
            return "both"
        if self.web_mode:
            return "web"
        return "app"

    def display_name(self):
        return "{} ({})".format(re.sub(r"<[^<]+?>", "", self.question), self.mode())

    def __str__(self):
        return self.display_name()

    class Meta(object):
        ordering = ["order"]


class UpdateNotice(BaseModel):
    notice = CKEditor5Field()
    app_mode = models.BooleanField(default=True)
    web_mode = models.BooleanField(default=True)
    version = models.FloatField()

    def save(self, *args, **kwargs):
        return super().save(*args, **kwargs)

    def mode(self):
        if self.web_mode and self.app_mode:
            return "both"
        if self.web_mode:
            return "web"
        return "app"

    class Meta(object):
        ordering = ["-version"]


APP_VERSION_PATTERN = re.compile(r"^\s*v?(\d+(?:\.\d+)*)")


def parse_app_version(value):
    """Turn a version string such as "4.0.0" into a comparable tuple, padded so "4" == "4.0.0".

    Returns None when the value does not start with a number.
    """
    match = APP_VERSION_PATTERN.match(value or "")
    if not match:
        return None
    parts = [int(part) for part in match.group(1).split(".")][:4]
    return tuple(parts + [0] * (4 - len(parts)))


app_version_validator = RegexValidator(r"^\d+(\.\d+){0,3}$", "Enter a version number such as 4 or 4.1 or 4.1.2.")


class SiteMessage(BaseModel):
    """A dynamic announcement/notice banner controlled from the Django admin.

    Replaces the previously hard-coded "New" banner in the frontend, allowing
    staff to add, style, target, and expire messages without a code change.
    """

    TAG_COLOR_CHOICES = (
        ("emerald", "Green"),
        ("blue", "Blue"),
        ("amber", "Amber / Yellow"),
        ("red", "Red"),
        ("purple", "Purple"),
        ("gray", "Gray"),
    )

    # A notice is a banner of its own. A What's New entry joins the others in one
    # "What's new" banner and sheet; apps older than that sheet never receive them.
    # An Update entry is a feature that needs a newer app: it joins the same banner,
    # and the sheet groups it under "Update to get" with a link to the store. Only
    # the apps receive Update entries, and only the versions their rules name.
    KIND_NOTICE = "notice"
    KIND_WHATS_NEW = "whats_new"
    KIND_UPDATE = "update"
    KIND_CHOICES = (
        (KIND_NOTICE, "Notice (a banner of its own)"),
        (KIND_WHATS_NEW, "What's New entry (grouped with the others)"),
        (KIND_UPDATE, "Update entry (a feature that needs a newer app)"),
    )
    GROUPED_KINDS = (KIND_WHATS_NEW, KIND_UPDATE)
    APP_ONLY_KINDS = (KIND_UPDATE,)

    kind = models.CharField(
        max_length=20,
        choices=KIND_CHOICES,
        default=KIND_NOTICE,
        help_text=(
            "Notices show as their own banner, as before. What's New entries are gathered into one "
            "'What's new' banner that opens a sheet listing them all; app versions without that sheet "
            "(before 4.1.0) never receive them. Update entries join the same banner and are grouped in "
            "the sheet under 'Update to get', with a link to the App Store or Google Play; give them "
            "version rules naming the app versions that lack the feature."
        ),
    )
    title = models.CharField(
        max_length=80,
        blank=True,
        default="",
        help_text="What's New and Update entries only: a short name for the feature (e.g. 'Offline mode').",
    )
    link_text = models.CharField(
        max_length=40,
        blank=True,
        default="",
        help_text=(
            "What's New entries only: the label of the link button (e.g. 'Try it'). Defaults to 'Try it'. "
            "Update entries always link to the store."
        ),
    )
    tag_text = models.CharField(
        max_length=40,
        blank=True,
        default="",
        help_text="Short label shown in the colored tag (e.g. 'New'). Leave blank to hide the tag.",
    )
    tag_color = models.CharField(
        max_length=20,
        choices=TAG_COLOR_CHOICES,
        default="emerald",
        help_text="Color of the tag.",
    )
    text = models.CharField(max_length=500, help_text="The main message text.")
    link = models.CharField(
        max_length=1000,
        blank=True,
        default="",
        help_text="Optional link destination. Use an internal path (e.g. /calendar) or a full URL (https://...).",
    )

    dismissible = models.BooleanField(default=True, help_text="Allow users to dismiss (close) the message.")
    dismiss_permanent = models.BooleanField(
        default=True,
        help_text=(
            "Only applies when the message is dismissible. When checked, a dismissed message stays hidden "
            "forever on that device. When unchecked, it reappears on the user's next visit/session."
        ),
    )

    show_on_web = models.BooleanField(default=True, help_text="Show this message on the website.")
    show_on_android = models.BooleanField(default=True, help_text="Show this message in the Android app.")
    show_on_ios = models.BooleanField(default=True, help_text="Show this message in the iOS app.")

    # Optional app version bounds, one rule per native platform. Versions are the
    # store version (iOS CFBundleShortVersionString / Android versionName), which
    # the app sends as ?app_version=. The website ignores these rules.
    VERSION_ANY = ""
    VERSION_LT = "lt"
    VERSION_LTE = "lte"
    VERSION_EQ = "eq"
    VERSION_GTE = "gte"
    VERSION_GT = "gt"
    VERSION_BETWEEN = "between"
    VERSION_RULE_CHOICES = (
        (VERSION_ANY, "Any version"),
        (VERSION_LT, "Older than (<)"),
        (VERSION_LTE, "This version or older (≤)"),
        (VERSION_EQ, "Exactly (=)"),
        (VERSION_GTE, "This version or newer (≥)"),
        (VERSION_GT, "Newer than (>)"),
        (VERSION_BETWEEN, "Between, inclusive (≥ and ≤)"),
    )
    VERSION_RULE_SYMBOLS = {
        VERSION_LT: "<",
        VERSION_LTE: "≤",
        VERSION_EQ: "=",
        VERSION_GTE: "≥",
        VERSION_GT: ">",
    }
    VERSION_RULE_TESTS = {
        VERSION_LT: lambda current, low, high: current < low,
        VERSION_LTE: lambda current, low, high: current <= low,
        VERSION_EQ: lambda current, low, high: current == low,
        VERSION_GTE: lambda current, low, high: current >= low,
        VERSION_GT: lambda current, low, high: current > low,
        VERSION_BETWEEN: lambda current, low, high: low <= current <= high,
    }
    PLATFORM_LABELS = {"ios": "iOS", "android": "Android"}

    ios_version_rule = models.CharField(
        "iOS version rule",
        max_length=10,
        choices=VERSION_RULE_CHOICES,
        blank=True,
        default=VERSION_ANY,
        help_text="Limit the message to some iOS app versions. Leave as 'Any version' for all.",
    )
    ios_version = models.CharField(
        "iOS version",
        max_length=20,
        blank=True,
        default="",
        validators=[app_version_validator],
        help_text="e.g. 4.1.0. For 'Between' this is the lower bound.",
    )
    ios_version_to = models.CharField(
        "iOS upper version",
        max_length=20,
        blank=True,
        default="",
        validators=[app_version_validator],
        help_text="Only for 'Between': the upper bound (inclusive).",
    )
    android_version_rule = models.CharField(
        "Android version rule",
        max_length=10,
        choices=VERSION_RULE_CHOICES,
        blank=True,
        default=VERSION_ANY,
        help_text="Limit the message to some Android app versions. Leave as 'Any version' for all.",
    )
    android_version = models.CharField(
        "Android version",
        max_length=20,
        blank=True,
        default="",
        validators=[app_version_validator],
        help_text="e.g. 4.1.0. For 'Between' this is the lower bound.",
    )
    android_version_to = models.CharField(
        "Android upper version",
        max_length=20,
        blank=True,
        default="",
        validators=[app_version_validator],
        help_text="Only for 'Between': the upper bound (inclusive).",
    )

    active = models.BooleanField(default=True, help_text="Uncheck to hide the message without deleting it.")
    expiration_date = models.DateTimeField(
        null=True,
        blank=True,
        help_text="Optional. After this date/time the message will no longer be shown.",
    )
    order = models.PositiveSmallIntegerField(default=0, help_text="Lower numbers appear first.")

    class Meta:
        ordering = ["order", "-created"]

    def __str__(self):
        return self.text[:60] if self.text else "Site Message"

    def _version_rule(self, platform):
        return (
            getattr(self, f"{platform}_version_rule"),
            getattr(self, f"{platform}_version"),
            getattr(self, f"{platform}_version_to"),
        )

    def clean(self):
        super().clean()
        errors = {}
        if self.kind in self.GROUPED_KINDS and not self.title:
            errors["title"] = "Give a What's New or Update entry a title."
        if self.kind == self.KIND_UPDATE:
            # Without a rule, apps that already have the feature would be told to update.
            for platform, label in self.PLATFORM_LABELS.items():
                if getattr(self, f"show_on_{platform}") and not getattr(self, f"{platform}_version_rule"):
                    errors[f"{platform}_version_rule"] = (
                        f"Choose the {label} versions that need the update (e.g. 'Older than 4.2.0'), "
                        f"or don't show it on {label}."
                    )
        for platform, label in self.PLATFORM_LABELS.items():
            rule, version, version_to = self._version_rule(platform)
            if not rule:
                if version or version_to:
                    errors[f"{platform}_version_rule"] = (
                        f"Choose a rule for the {label} version, or clear the version."
                    )
                continue
            if not version:
                errors[f"{platform}_version"] = "Enter a version for this rule."
            if rule == self.VERSION_BETWEEN:
                low, high = parse_app_version(version), parse_app_version(version_to)
                if not version_to:
                    errors[f"{platform}_version_to"] = "Enter the upper version for 'Between'."
                elif low and high and high < low:
                    errors[f"{platform}_version_to"] = "The upper version must not be lower than the lower version."
            elif version_to:
                errors[f"{platform}_version_to"] = "The upper version is only used with 'Between'."
        if errors:
            raise ValidationError(errors)

    def matches_app_version(self, platform, app_version):
        """Whether an app on this platform ("ios" or "android") at this version should see the message.

        Messages without a rule for the platform always match. A message with a rule is hidden
        when the version is missing or unreadable, so it never reaches an app it was not meant for.
        """
        if platform not in self.PLATFORM_LABELS:
            return True
        rule, version, version_to = self._version_rule(platform)
        if not rule:
            return True
        current = parse_app_version(app_version)
        low = parse_app_version(version)
        high = parse_app_version(version_to)
        if current is None or low is None or (rule == self.VERSION_BETWEEN and high is None):
            return False
        return self.VERSION_RULE_TESTS[rule](current, low, high)

    def version_rule_summary(self, platform):
        """A short description such as "iOS ≥ 4.1.0", or "" when there is no rule."""
        rule, version, version_to = self._version_rule(platform)
        if not rule:
            return ""
        label = self.PLATFORM_LABELS[platform]
        if rule == self.VERSION_BETWEEN:
            return f"{label} {version}–{version_to}"
        return f"{label} {self.VERSION_RULE_SYMBOLS[rule]} {version}"


class Setting(BaseModel):
    MAIN_SETTINGS = 1
    ADDITIONAL_SETTINGS = 2
    EXPERT_SETTINGS = 3
    SETTING_TYPES = (
        (MAIN_SETTINGS, "Settings"),
        (ADDITIONAL_SETTINGS, "Additional Settings"),
        (EXPERT_SETTINGS, "Expert Settings"),
    )

    DAILY_OFFICE_SITE = 1
    FAMILY_PRAYER_SITE = 2
    SETTING_SITES = (
        (DAILY_OFFICE_SITE, "Daily Office"),
        (FAMILY_PRAYER_SITE, "Family Prayer"),
    )

    name = models.CharField(max_length=255)
    title = models.CharField(max_length=512)
    description = models.TextField(blank=True, null=True)
    order = models.PositiveSmallIntegerField(blank=True, null=True)
    setting_type = models.PositiveSmallIntegerField(choices=SETTING_TYPES, null=False, default=MAIN_SETTINGS)
    site = models.PositiveSmallIntegerField(choices=SETTING_SITES, null=False, default=DAILY_OFFICE_SITE)
    setting_string_order = models.PositiveSmallIntegerField(null=False, default=0)


class SettingOption(BaseModel):
    DEFAULT_ABBREVIATION = "A"
    setting = models.ForeignKey(Setting, on_delete=models.CASCADE)
    order = models.PositiveSmallIntegerField(blank=True, null=True)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, null=True)
    value = models.CharField(max_length=255)
    abbreviation = models.CharField(null=False, max_length=1, default=DEFAULT_ABBREVIATION)


class CollectType(BaseModel):
    name = models.CharField(max_length=255)
    key = models.CharField(max_length=255)
    order = models.PositiveSmallIntegerField(default=0)

    def __str__(self):
        return self.name


class CollectTagCategory(BaseModel):
    name = models.CharField(max_length=255)
    key = models.CharField(max_length=255)
    order = models.PositiveSmallIntegerField(default=0)

    def __str__(self):
        return self.name


class CollectTag(BaseModel):
    name = models.CharField(max_length=255)
    key = models.CharField(max_length=255)
    collect_tag_category = models.ForeignKey(CollectTagCategory, on_delete=models.SET_NULL, null=True, blank=True)
    order = models.PositiveSmallIntegerField(default=0)

    def __str__(self):
        return self.name


class AbstractCollect(object):
    text = ""
    traditional_text = ""

    def __init__(self, text, traditional_text):
        self.text = text
        self.traditional_text = traditional_text

    @property
    def traditional_text_no_tags(self):
        from office.management.commands.import_collects import do_strip_tags

        return do_strip_tags(self.traditional_text).replace(" Amen.", "")

    @property
    def text_no_tags(self):
        from office.management.commands.import_collects import do_strip_tags

        return do_strip_tags(self.text).replace(" Amen.", "")


class Collect(BaseModel):
    COLLECT_TYPES = (
        ("year", "Collects of the Christian Year"),
        ("occasional", "Occasional Prayers"),
        ("office_prayers", "Collects from the Daily Office"),
        ("burial_rite", "Collects from the Burial Rite"),
        ("other", "Other Collects"),
    )

    title = models.CharField(max_length=255)
    text = CKEditor5Field()
    normalized_text = models.TextField(blank=True, null=True)
    traditional_text = CKEditor5Field(blank=True, null=True)
    normalized_traditional_text = models.TextField(blank=True, null=True)
    chinese_text = models.TextField(blank=True, null=True)
    spanish_text = models.TextField(blank=True, null=True)
    collect_type = models.ForeignKey(CollectType, on_delete=models.SET_NULL, null=True, blank=True)
    order = models.PositiveSmallIntegerField(default=0)
    number = models.PositiveSmallIntegerField(null=True, blank=True)
    tags = models.ManyToManyField(CollectTag)
    attribution = models.CharField(max_length=255, blank=True, null=True)
    metrical_collect = models.ForeignKey("office.MetricalCollect", null=True, blank=True, on_delete=models.SET_NULL)
    metrical_collect_2 = models.ForeignKey(
        "office.MetricalCollect", null=True, blank=True, on_delete=models.SET_NULL, related_name="metrical_collect_2"
    )
    metrical_collect_3 = models.ForeignKey(
        "office.MetricalCollect", null=True, blank=True, on_delete=models.SET_NULL, related_name="metrical_collect_3"
    )

    @property
    def traditional_text_no_tags(self):
        from office.management.commands.import_collects import do_strip_tags

        return do_strip_tags(self.traditional_text).replace(" Amen.", "")

    @property
    def text_no_tags(self):
        from office.management.commands.import_collects import do_strip_tags

        return do_strip_tags(self.text).replace(" Amen.", "")

    @property
    def chinese_text_no_tags(self):
        if not self.chinese_text:
            return None
        from office.management.commands.import_collects import do_strip_tags

        return do_strip_tags(self.chinese_text).replace("阿們。", "").replace(" Amen.", "").strip()

    @property
    def spanish_text_no_tags(self):
        if not self.spanish_text:
            return None
        from office.management.commands.import_collects import do_strip_tags

        return do_strip_tags(self.spanish_text).replace("Amén.", "").replace(" Amen.", "").strip()

    def __str__(self):
        return self.title


class Scripture(BaseModel):
    BIBLE_TRANSLATIONS = frozenset(
        {
            "esv",
            "kjv",
            "rsv",
            "nrsvce",
            "nabre",
            "niv",
            "nasb",
            "coverdale",
            "renewed_coverdale",
            "cuvs",
            "cuv",
            "sigao",
            "znsigao",
            "nvi",
            "rv1960",
        }
    )
    INVALID_TRANSLATION_VALUES = frozenset({"undefined", "null", "none"})

    @classmethod
    def normalize_bible_translation(cls, translation, default="esv"):
        if not translation:
            return default
        translation = str(translation).lower().strip()
        if translation in cls.INVALID_TRANSLATION_VALUES:
            return default
        if translation not in cls.BIBLE_TRANSLATIONS:
            return default
        return translation

    passage = models.CharField(max_length=255)
    esv = models.TextField(blank=True, null=True)
    kjv = models.TextField(blank=True, null=True)
    rsv = models.TextField(blank=True, null=True)
    nrsvce = models.TextField(blank=True, null=True)
    nabre = models.TextField(blank=True, null=True)
    niv = models.TextField(blank=True, null=True)
    nasb = models.TextField(blank=True, null=True)
    coverdale = models.TextField(blank=True, null=True)
    renewed_coverdale = models.TextField(blank=True, null=True)
    cuvs = models.TextField(blank=True, null=True)
    cuv = models.TextField(blank=True, null=True)
    sigao = models.TextField(blank=True, null=True)
    znsigao = models.TextField(blank=True, null=True)
    nvi = models.TextField(blank=True, null=True)
    rv1960 = models.TextField(blank=True, null=True)

    @staticmethod
    def no_headings(markup):
        if not markup:
            markup = ""
        soup = BeautifulSoup(markup, "html.parser")
        for sup in soup.find_all("h1"):
            sup.decompose()
        for sup in soup.find_all("h2"):
            sup.decompose()
        for div in soup.find_all("h3"):
            div.decompose()
        for div in soup.find_all("h4"):
            div.decompose()
        for div in soup.find_all("h5"):
            div.decompose()

        return str(soup)

    VERSE_NUMBER_CLASSES = frozenset({"versenum", "verse-num", "verse-number"})

    @staticmethod
    def without_opening_chapter_number(markup):
        """Show verse 1 instead of the chapter number when a reading opens a chapter.

        Bible Gateway marks verse 1 with the chapter number (<span class="chapternum">59 </span>),
        which repeats the citation above the reading. Chapter numbers later in a reading that
        crosses chapters are kept, since they show where the new chapter begins.
        """
        if not markup or "chapternum" not in markup:
            return markup
        soup = BeautifulSoup(markup, "html.parser")
        for tag in soup.find_all(True):
            classes = set(tag.get("class") or [])
            if classes & Scripture.VERSE_NUMBER_CLASSES:
                return markup
            if "chapternum" in classes:
                verse = soup.new_tag("sup", attrs={"class": "versenum"})
                verse.string = "1 "
                tag.replace_with(verse)
                return str(soup)
        return markup

    # Verse and chapter number markers in stored readings: Bible Gateway (versenum, chapternum),
    # the ESV XML adapter (verse-num) and Oremus (cc vnumVis).
    NUMBER_MARKER_CLASSES = frozenset({"versenum", "verse-num", "verse-number", "chapternum", "vnumVis"})

    @staticmethod
    def no_verse_numbers(markup):
        """Remove verse and chapter numbers so a reading runs as continuous text."""
        if not markup:
            return markup
        soup = BeautifulSoup(markup, "html.parser")
        markers = [tag for tag in soup.find_all(True) if set(tag.get("class") or []) & Scripture.NUMBER_MARKER_CLASSES]
        if not markers:
            return markup
        for tag in markers:
            tag.decompose()
        return str(soup)

    @property
    def esv_no_headings(self):
        return self.no_headings(self.esv)

    @property
    def kjv_no_headings(self):
        return self.no_headings(self.kjv)

    @property
    def rsv_no_headings(self):
        return self.no_headings(self.rsv)

    @property
    def nrsvce_no_headings(self):
        return self.no_headings(self.nrsvce)

    @property
    def nabre_no_headings(self):
        return self.no_headings(self.nabre)

    @property
    def niv_no_headings(self):
        return self.no_headings(self.niv)

    @property
    def nasb_no_headings(self):
        return self.no_headings(self.nasb)

    @property
    def coverdale_no_headings(self):
        return self.no_headings(self.coverdale)

    @property
    def renewed_coverdale_no_headings(self):
        return self.no_headings(self.renewed_coverdale)

    @property
    def nvi_no_headings(self):
        return self.no_headings(self.nvi)

    @property
    def rv1960_no_headings(self):
        return self.no_headings(self.rv1960)

    @property
    def apocrypha(self):
        return self.esv == "-" or self.esv == ""

    @property
    def ending_call(self):
        if "Psalm" in self.passage:
            return ""
        first_word = self.passage.split(" ")[0]
        if first_word in ["Matthew", "Mark", "Luke", "John"]:
            return "The Gospel of the Lord."
        return "Here ends the reading" if self.apocrypha else "The Word of the Lord"

    @property
    def ending_response(self):
        if "Psalm" in self.passage:
            return ""
        first_word = self.passage.split(" ")[0]
        if first_word in ["Matthew", "Mark", "Luke", "John"]:
            return "Praise to you, Lord Christ."
        return "" if self.apocrypha else "Thanks be to God"

    @property
    def citation(self):
        try:
            if "Psalm" in self.passage:
                return ""
            return passage_to_citation(self.passage, mass=True)
        except Exception as e:
            print(e)
            return "Error"

    @property
    def initial_response(self):
        try:
            first_word = self.passage.split(" ")[0]
            if first_word in ["Matthew", "Mark", "Luke", "John"]:
                return "Glory to you, Lord Christ."
            return ""
        except Exception as e:
            return ""


class LectionaryItem(BaseModel):
    commemoration = models.ForeignKey(Commemoration, on_delete=models.SET_NULL, null=True, blank=True)
    sanctorale_commemoration = models.ForeignKey(
        SanctoraleCommemoration,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sanctorale_lectionary_items",
    )
    proper = models.ForeignKey(Proper, on_delete=models.SET_NULL, null=True, blank=True)
    common = models.ForeignKey(Common, on_delete=models.SET_NULL, null=True, blank=True)
    order = models.PositiveSmallIntegerField(default=0)
    service = models.CharField(max_length=255)

    @cached_property
    def name(self):
        if self.commemoration:
            return self.commemoration.name
        if self.proper:
            return f"Proper {self.proper.number}"
        if self.common:
            return self.common.name
        return "Lectionary Entry"

    @cached_property
    def name_and_service(self):
        if self.service:
            return f"{self.name} ({self.service})"
        return self.name

    @cached_property
    def mass_readings(self):
        if self.commemoration:
            mass_readings = self.commemoration.mass_readings
            return [mass_reading for mass_reading in mass_readings if mass_reading.service == self.service]
        if self.proper:
            return self.proper.mass_readings
        if self.common:
            return self.common.mass_readings

    def mass_readings_by_year(self, year="A"):
        return [reading for reading in self.mass_readings if year in reading.years]

    @cached_property
    def year_a(self):
        return self.mass_readings_by_year("A")

    @cached_property
    def year_b(self):
        return self.mass_readings_by_year("B")

    @cached_property
    def year_c(self):
        return self.mass_readings_by_year("C")

    @cached_property
    def date_string(self):
        if self.sanctorale_commemoration:
            date_string = datetime.datetime(
                2019, self.sanctorale_commemoration.month, self.sanctorale_commemoration.day
            )
            return date_string.strftime("%B %-d")
        if self.proper:
            start = self.proper.start_date.strftime("%B %-d")
            end = self.proper.end_date.strftime("%B %-d")
            if self.proper.number in [1, 2]:
                return f"Weekdays following the Sunday from {start} to {end}"
            return f"Sunday from {start} to {end}"
        return ""

    def year_to_readings(self, year):
        if year.upper() == "B":
            return self.year_b
        elif year.upper() == "C":
            return self.year_c
        else:
            return self.year_a

    def combine_short_and_long_passage(self, reading, year):
        year = year.upper().strip()
        if not reading.short_scripture:
            return f'<a href="/mass_readings/{year}/#{self.pk}_{reading.long_scripture.pk}">{reading.long_scripture.passage}</a>'
        short_passage = re.sub(r"[a-zA-Z]", "", reading.short_scripture.passage).strip()
        return f'<a href="/mass_readings/{year}/#{self.pk}_{reading.long_scripture.pk}">{reading.long_scripture.passage} [<em> or, {short_passage}</em> ]</a>'

    def passages_for_year_and_number(self, year, number):
        readings = self.year_to_readings(year)
        readings = [
            self.combine_short_and_long_passage(reading, year)
            for reading in readings
            if reading.reading_number == number
        ]
        return " <em>or</em> ".join(readings)

    def reading_1_passages(self, year):
        return self.passages_for_year_and_number(year, 1)

    def reading_2_passages(self, year):
        return self.passages_for_year_and_number(year, 2)

    def reading_3_passages(self, year):
        return self.passages_for_year_and_number(year, 3)

    def reading_4_passages(self, year):
        return self.passages_for_year_and_number(year, 4)

    @cached_property
    def reading_1_a_passages(self):
        return self.reading_1_passages(year="A")

    @cached_property
    def reading_2_a_passages(self):
        return self.reading_2_passages(year="A")

    @cached_property
    def reading_3_a_passages(self):
        return self.reading_3_passages(year="A")

    @cached_property
    def reading_4_a_passages(self):
        return self.reading_4_passages(year="A")

    @cached_property
    def reading_1_b_passages(self):
        return self.reading_1_passages(year="B")

    @cached_property
    def reading_2_b_passages(self):
        return self.reading_2_passages(year="B")

    @cached_property
    def reading_3_b_passages(self):
        return self.reading_3_passages(year="B")

    @cached_property
    def reading_4_b_passages(self):
        return self.reading_4_passages(year="B")

    @cached_property
    def reading_1_c_passages(self):
        return self.reading_1_passages(year="C")

    @cached_property
    def reading_2_c_passages(self):
        return self.reading_2_passages(year="C")

    @cached_property
    def reading_3_c_passages(self):
        return self.reading_3_passages(year="C")

    @cached_property
    def reading_4_c_passages(self):
        return self.reading_4_passages(year="C")

    @cached_property
    def collects(self):
        collects = []
        if self.commemoration:
            if self.commemoration.collect_1:
                collects.append(self.commemoration.collect_1)
            if self.commemoration.collect_2:
                collects.append(self.commemoration.collect_2)
            if self.commemoration.collect_eve:
                collects.append(self.commemoration.collect_eve)
        if self.proper:
            if self.proper.collect_1:
                collects.append(self.proper.collect_1)
        if self.common:
            if self.common.collect_1:
                collects.append(self.common.collect_1)
            if self.common.collect_2:
                collects.append(self.common.collect_2)
        return collects


class PronunciationOverride(models.Model):
    """Admin-editable text substitutions applied to TTS input before synthesis.

    These affect only the audio input (and therefore the generated clip hash),
    never the text displayed to the user. Kept in the database so that
    "this sounds wrong" reports are a data edit rather than a code change.
    """

    CACHE_KEY = "tts_pronunciation_overrides_v2"

    match = models.CharField(max_length=255, help_text="Text (or regex) to find in the TTS input before synthesis.")
    replacement = models.CharField(max_length=255, blank=True, default="", help_text="Replacement text.")
    is_regex = models.BooleanField(default=False, help_text="Treat 'match' as a regular expression.")
    providers = models.CharField(
        max_length=128,
        blank=True,
        default="",
        help_text="Comma-separated TTS providers this rule applies to (e.g. openai). Leave blank for all.",
    )
    order = models.PositiveIntegerField(default=0, help_text="Lower numbers are applied first.")
    enabled = models.BooleanField(default=True)
    note = models.CharField(max_length=255, blank=True, default="")
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("order", "id")

    def __str__(self):
        return f"{self.match!r} -> {self.replacement!r}"

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        self._clear_cache()

    def delete(self, *args, **kwargs):
        super().delete(*args, **kwargs)
        self._clear_cache()

    @classmethod
    def _clear_cache(cls):
        from django.core.cache import cache

        cache.delete(cls.CACHE_KEY)

    @classmethod
    def cached_rules(cls):
        from django.core.cache import cache

        rules = cache.get(cls.CACHE_KEY)
        if rules is None:
            rules = list(
                cls.objects.filter(enabled=True)
                .order_by("order", "id")
                .values("match", "replacement", "is_regex", "providers")
            )
            cache.set(cls.CACHE_KEY, rules, 60)
        return rules

    @classmethod
    def apply(cls, text, provider=None):
        if not text:
            return text
        for rule in cls.cached_rules():
            allowed = [name.strip().lower() for name in (rule.get("providers") or "").split(",") if name.strip()]
            if allowed and (not provider or provider.lower() not in allowed):
                continue
            if rule["is_regex"]:
                text = re.sub(rule["match"], rule["replacement"], text)
            else:
                text = text.replace(rule["match"], rule["replacement"])
        return text


class AudioClip(BaseModel):
    """Tracks which normalized text maps to which generated TTS audio file.

    Enables deleting/rebuilding individual clips and pruning orphaned files
    left behind when voices, pacing, or pronunciation change.
    """

    KINDS = (
        ("line", "Single line"),
        ("group", "Grouped lines"),
        ("reader", "Reading sentence"),
        ("silence", "Silence"),
    )

    key = models.CharField(max_length=64, unique=True, db_index=True, help_text="uuid5 stem / filename base.")
    filename = models.CharField(max_length=128)
    text = models.TextField(blank=True, default="", help_text="Normalized text sent to the TTS provider.")
    line_type = models.CharField(max_length=64, blank=True, default="")
    provider = models.CharField(max_length=32, blank=True, default="", db_index=True)
    voice = models.CharField(max_length=32, blank=True, default="", db_index=True)
    model = models.CharField(max_length=32, blank=True, default="")
    speed = models.FloatField(default=1.0)
    kind = models.CharField(max_length=16, choices=KINDS, default="line")
    duration = models.FloatField(null=True, blank=True, help_text="Length in seconds (via mutagen).")
    word_timing = models.JSONField(
        blank=True,
        default=list,
        help_text="Provider word alignment relative to the beginning of this clip.",
    )

    class Meta:
        ordering = ("line_type", "voice", "text")

    def __str__(self):
        return f"{self.voice} [{self.line_type}] {self.text[:60]}"

    @property
    def file_path(self):
        import os

        from django.conf import settings

        return os.path.join(settings.MEDIA_ROOT, self.filename)

    def delete_file(self):
        import os

        from office.audio_retention import is_permanent

        try:
            if self.filename and os.path.isfile(self.file_path) and not is_permanent(self.file_path):
                os.remove(self.file_path)
                sidecar = f"{self.file_path}.json"
                if os.path.isfile(sidecar):
                    os.remove(sidecar)
                return True
        except OSError:
            pass
        return False


class TTSGeneration(models.Model):
    """One paid text-to-speech request that produced a cached clip.

    ``check_tts_spend`` compares these with what the provider bills, so spend
    the cache does not explain (repeated generations, retries the provider
    charged for) is noticed within a day. ``regenerated`` marks audio that had
    been generated before and was paid for again.
    """

    created = models.DateTimeField(auto_now_add=True, db_index=True)
    provider = models.CharField(max_length=32)
    kind = models.CharField(max_length=16, help_text="dialogue, or the AudioClip kind.")
    key = models.CharField(max_length=64, db_index=True)
    characters = models.PositiveIntegerField(help_text="Characters submitted, as the provider bills them.")
    regenerated = models.BooleanField(default=False)

    class Meta:
        ordering = ("-created",)

    def __str__(self):
        return f"{self.provider} {self.kind} {self.characters} chars{' (regenerated)' if self.regenerated else ''}"


class MetricalCollect(BaseModel):
    collect_number = models.PositiveSmallIntegerField(null=True, blank=True)
    original_collect = models.TextField(max_length=255, null=True, blank=True)
    normalized_original_collect = models.TextField(max_length=255, null=True, blank=True)
    tune_name = models.CharField(max_length=255, null=True, blank=True)
    first_line = models.CharField(max_length=255, null=True, blank=True)
    pdf_link = models.URLField(null=True, blank=True)
    site_link = models.URLField(null=True, blank=True)
    midi_link = models.URLField(null=True, blank=True)
    lyrics = models.TextField(null=True, blank=True)
    text_source = models.CharField(max_length=255, null=True, blank=True)
    tune_source = models.CharField(max_length=255, null=True, blank=True)
    name = models.CharField(max_length=255, null=True, blank=True)


class AlternateReading(BaseModel):
    """Reviewed first-lesson alternatives; appointed OfficeDay rows stay intact."""

    office_day = models.OneToOneField(OfficeDay, on_delete=models.CASCADE, related_name="alternate_reading")
    donor_office = models.CharField(max_length=2, choices=(("mp", "Morning Prayer"), ("ep", "Evening Prayer")))
    whole = models.ForeignKey(Scripture, on_delete=models.PROTECT, related_name="alternate_whole")
    morning = models.ForeignKey(Scripture, on_delete=models.PROTECT, related_name="alternate_morning")
    evening = models.ForeignKey(Scripture, on_delete=models.PROTECT, related_name="alternate_evening")
    short_whole = models.ForeignKey(
        Scripture, on_delete=models.PROTECT, related_name="alternate_short_whole", null=True, blank=True
    )
    short_morning = models.ForeignKey(
        Scripture, on_delete=models.PROTECT, related_name="alternate_short_morning", null=True, blank=True
    )
    short_evening = models.ForeignKey(
        Scripture, on_delete=models.PROTECT, related_name="alternate_short_evening", null=True, blank=True
    )


class ContentChange(models.Model):
    """One entry in the log devices read to refresh what they downloaded for offline use.

    The app keeps days of offices on the device (app/src/offline/). Each sync
    asks ``/api/v1/content_changes?since=<version>`` for what changed after the
    last entry it has seen (``id`` is the version) and marks those downloads
    stale; nothing is deleted, so a device that is offline keeps praying from
    what it has.

    ``soft`` changes (every admin edit records one, see ``OfficeConfig.ready``)
    refresh today and tomorrow at once and the rest of the download window as
    each day comes near, or as it is opened online. ``urgent`` changes refresh
    everything at the next sync; record those with
    ``manage.py invalidate_offline --urgent``. A change with no dates covers
    every date. Entries older than ``offline_content.KEEP_FOR`` are removed as
    new ones are recorded.
    """

    SOURCE_ADMIN = "admin"
    SOURCE_MANUAL = "manual"
    SOURCE_CHOICES = [(SOURCE_ADMIN, "Admin edit"), (SOURCE_MANUAL, "Manual")]

    created = models.DateTimeField(auto_now_add=True, db_index=True)
    start_date = models.DateField(
        null=True, blank=True, help_text="First date affected. Leave both dates empty for every date."
    )
    end_date = models.DateField(null=True, blank=True, help_text="Last date affected (defaults to the first).")
    urgent = models.BooleanField(
        default=False,
        help_text="Refresh every downloaded day at once, rather than as each day comes near.",
    )
    source = models.CharField(max_length=20, choices=SOURCE_CHOICES, default=SOURCE_MANUAL)
    note = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-id"]
        verbose_name = "offline content change"
        verbose_name_plural = "offline content changes"

    def __str__(self):
        if self.start_date:
            scope = f"{self.start_date}–{self.end_date or self.start_date}"
        else:
            scope = "every date"
        return f"v{self.id}: {scope}{' (urgent)' if self.urgent else ''} {self.note}".strip()

    def clean(self):
        if self.end_date and not self.start_date:
            raise ValidationError({"start_date": "Give a first date, or leave both dates empty for every date."})
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValidationError({"end_date": "The last date can't be before the first."})
