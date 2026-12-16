import csv
import bugsnag
import datetime
import json
import logging
import os
import re
import subprocess
from collections import defaultdict
from contextvars import ContextVar
from urllib.parse import quote

import mailchimp_marketing as MailchimpMarketing
from distutils.util import strtobool
from django.conf import settings
from django.contrib.sites.models import Site
from django.http import HttpResponse
from django.test import RequestFactory
from django.urls import resolve
from django.db.models import Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.functional import cached_property
from django.views.decorators.csrf import csrf_exempt
from django.views.generic.base import TemplateResponseMixin
from mailchimp_marketing.api_client import ApiClientError
from mutagen.mp3 import MP3
from rest_framework import serializers, mixins, viewsets
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ViewSet

from churchcal.api.permissions import ReadOnly
from churchcal.api.serializer import DaySerializer, CommemorationSerializer
from churchcal.calculations import get_calendar_date, get_church_year
from churchcal.models import Commemoration
from office import audio_builds, response_cache
from office.alternate_readings import alternate_first_lesson, scripture_translation
from office.audio_builds import AudioNotReady, ensure_generation_allowed, generation_deferred, release_db_connections
from office.audio_spend import paid_before, record_generation, report_regeneration, submitted_characters
from office.audio_ceremony import INTERCESSION_INVITATION, INTERCESSION_MODULE, frame_tracks
from office.combined_track import ensure_combined_track
from office.api.line import Line
from office.api.serializers import UpdateNoticeSerializer, SiteMessageSerializer
from office.api.translations import get_csv_suffix, is_chinese
from office.api.views import Module
from office.api.views.ep import EPOpeningSentence
from office.api.views.tts import get_tts_provider
from office.canticles import DefaultCanticles, BCP1979CanticleTable, REC2011CanticleTable, EP2, EP1, S8
from office.models import (
    UpdateNotice,
    HolyDayOfficeDay,
    OfficeDay,
    StandardOfficeDay,
    ThirtyDayPsalterDay,
    Setting,
    SettingOption,
    Collect,
    Scripture,
    SiteMessage,
)
from office.utils import passage_to_citation, get_client_ip, generate_uuid_from_string
from psalter.utils import get_psalms


class DialogueAudioUnavailable(APIException):
    status_code = 503
    default_detail = "Complete office audio is unavailable. Please try again later."
    default_code = "office_audio_unavailable"


class ReadingAudioUnavailable(APIException):
    status_code = 503
    default_detail = "Complete Scripture audio is unavailable. Please try again later."
    default_code = "reading_audio_unavailable"


class AudioBuildFailed(APIException):
    status_code = 503
    default_detail = "Audio could not be prepared for this office. Please try again later."
    default_code = "audio_build_failed"


# --- Text-to-speech configuration -------------------------------------------
# The active backend (OpenAI, Fish Audio, ...) is selected by the TTS_PROVIDER
# setting and encapsulates everything that affects the generated audio: model,
# speed, per-role voices, steering, and output sample rate. Keeping that on the
# provider means the clip cache key and AudioClip rows stay in sync no matter
# which service is used. See office/api/views/tts.py.
TTS_PROVIDER = get_tts_provider()
logger = logging.getLogger(__name__)
# Per-execution context: a batch must report missing clips as failures, without
# changing the web player's optional-clip fallback in another thread.
AUDIO_GENERATION_REQUIRED = ContextVar("audio_generation_required", default=False)
# Set only by the separate offline batch planner, never by HTTP input.
AUDIO_CLIP_COLLECTOR = ContextVar("audio_clip_collector", default=None)
# Natural silence (seconds) inserted when concatenating clips, encoded as mono
# mp3 at the provider's output sample rate so the final concat re-encode stays
# consistent.
TTS_GAP_GROUP = 0.5  # between speaker turns within a module
TTS_GAP_MODULE = 1.35  # between modules
# Short "breath" before a bare Amen/Alleluia response so it lands as an
# immediate, natural reply to the preceding line instead of after a full
# speaker-turn pause. Set to 0 to remove the gap entirely.
TTS_GAP_AMEN = 0.03
TTS_SILENCE_SAMPLE_RATE = TTS_PROVIDER.output_sample_rate
TTS_SILENCE_BITRATE = "160k"

# Bare congregational responses that should follow the previous line almost
# immediately. Compared against normalized text (lowercased, punctuation
# stripped, "ah-men" folded to "amen"), so "Amen.", "Ah-men.", "Alleluia.",
# "Amen. Alleluia." and "Ah-men. Alleluia." all match.
_IMMEDIATE_RESPONSE_TEXTS = frozenset(
    {
        "amen",
        "alleluia",
        "amen alleluia",
    }
)


def is_immediate_response(text):
    """True when ``text`` is a bare Amen/Alleluia response (see the set above)."""
    if not text:
        return False
    normalized = text.lower().replace("ah-men", "amen").replace("ah men", "amen")
    normalized = re.sub(r"[^a-z ]+", " ", normalized)
    normalized = re.sub(r"\s+", " ", normalized).strip()
    return normalized in _IMMEDIATE_RESPONSE_TEXTS


def voice_for_line_type(line_type):
    """Map a liturgical line_type to a voice for the active TTS provider."""
    return TTS_PROVIDER.voice_for_line_type(line_type)


def audio_base_url():
    """Absolute base URL for serving audio, resolved per environment.

    Uses SITE_ADDRESS (e.g. https://127.0.0.1:8000 in dev, the real domain in
    production) rather than the django.contrib.sites domain, which always points
    at production and therefore breaks local playback of freshly generated clips.
    """
    return settings.SITE_ADDRESS.rstrip("/")


def provider_media_name(filename, create_directory=True):
    """Media-relative name for a generated file under the active provider's
    subfolder, e.g. ``fish/<uuid>.mp3``.

    Cache-only lookups set create_directory=False so rendering an office does
    not require write access to the provider folder.

    The returned name is what we store on AudioClip.filename and append to
    MEDIA_URL / MEDIA_ROOT, so per-provider audio is neatly grouped and can be
    cleared by simply removing (or targeting) that one subfolder.
    """
    subdir = TTS_PROVIDER.media_subdir
    if create_directory:
        os.makedirs(os.path.join(settings.MEDIA_ROOT, subdir), exist_ok=True)
    return f"{subdir}/{filename}"


# Audio is only ever generated or served for English offices read from an ESV or
# KJV text -- the only combination the recorded voices and pronunciation
# overrides are tuned for. Everything else must never hit the TTS backend.
AUDIO_BIBLE_TRANSLATIONS = ("esv", "kjv")
AUDIO_DISPLAY_LANGUAGE = "english"


def audio_available(bible_translation, display_language):
    """Whether audio may be generated/served for this translation + language."""
    return (bible_translation or "").lower() in AUDIO_BIBLE_TRANSLATIONS and (
        display_language or ""
    ).lower() == AUDIO_DISPLAY_LANGUAGE


class UpdateNoticeView(TemplateResponseMixin, ListAPIView):
    queryset = UpdateNotice.objects.all()
    serializer_class = UpdateNoticeSerializer

    # def get_queryset(self):
    #     queryset = UpdateNotice.objects.order_by("-version", "-created")
    #     mode = self.request.path.split('/').pop()
    #     if mode == 'web':
    #         queryset = queryset.filter(web_mode=True)
    #     if mode == 'app':
    #         queryset = queryset.filter(app_mode=True)
    #     return queryset.all()


class Collects:
    pass


class Settings(dict):
    def __init__(self, request):
        settings = self._get_settings(request)
        settings["extra_collects"] = self._get_extra_collects(request)
        super().__init__(**settings)

    def _setting_options(self):
        settings = (
            Setting.objects.order_by("site", "setting_type", "order")
            .prefetch_related(
                Prefetch("settingoption_set", queryset=SettingOption.objects.order_by("order"), to_attr="options")
            )
            .all()
        )
        return {setting.name: [option.value for option in setting.options] for setting in settings}

    def _get_extra_collects(self, request):
        try:
            extra_collects = request.query_params.get("extra_collects", "")
            if not extra_collects:
                return []
            extra_collects = extra_collects.split(",")
            if not extra_collects:
                return []
            extra_collects = Collect.objects.filter(pk__in=extra_collects).all()
        except:
            return []
        return extra_collects

    def _get_settings(self, request):
        options = self._setting_options()
        settings = {name: values[0] for name, values in options.items()}
        for name, value in request.query_params.items():
            if name not in options:
                continue
            # Some clients join repeated scalar settings with commas. Preserve
            # a declared option verbatim, otherwise use the last supported value.
            if value in options[name]:
                settings[name] = value
                continue
            for candidate in reversed(value.split(",")):
                candidate = candidate.strip()
                if candidate in options[name]:
                    settings[name] = candidate
                    break
        return settings


# heading
# subheading
# citation
# html
# leader
# congregation
# rubric
# leader_dialogue
# congregation_dialogue


class MPOpeningSentence(Module):
    name = "Opening Sentence"

    def get_sentence(self):
        if "Thanksgiving Day" in self.office.date.primary.name:
            return {
                "sentence": "Honor the Lord with your wealth and with the firstfruits of all your produce; then your barns will be filled with plenty, and your vats will be bursting with wine.",
                "traditional": "Honor the Lord with thy substance, and with the firstfruits of all thine increase: So shall thy barns be filled with plenty, and thy presses shall burst out with new wine.",
                "citation": "PROVERBS 3:9-10",
            }

        if self.office.date.season.name == "Holy Week":
            return {
                "sentence": "Is it nothing to you, all you who pass by? Look and see if there is any sorrow like my sorrow, which was brought upon me, which the Lord inflicted on the day of his fierce anger.",
                "traditional": "Is it nothing to you, all ye that pass by? Behold, and see if there be any sorrow like unto my sorrow, which is done unto me, wherewith the Lord hath afflicted me in the day of his fierce anger.",
                "citation": "LAMENTATIONS 1:12",
            }

        if (
            self.office.date.season.name == "Lent"
            or self.office.date.primary.rank.name == "EMBER_DAY"
            or self.office.date.primary.rank.name == "ROGATION_DAY"
        ):
            if self.office.date.date.weekday() in [6, 2]:  # Sunday, Wednesday
                return {
                    "sentence": "Repent, for the kingdom of heaven is at hand.",
                    "traditional": "Repent ye: for the kingdom of heaven is at hand.",
                    "citation": "MATTHEW 3:2",
                }

            if self.office.date.date.weekday() in [0, 3, 5]:  # Monday, Thursday, Saturday
                return {
                    "sentence": "Turn your face from my sins, and blot out all my misdeeds.",
                    "traditional": "Turn thy face from my sins, and put out all my misdeeds.",
                    "citation": "PSALM 51:9",
                }

            return {
                "sentence": "If anyone would come after me, let him deny himself and take up his cross and follow me.",
                "traditional": "Whosoever will come after me, let him deny himself, and take up his cross, and follow me.",
                "citation": "MARK 8:34",
            }

        if self.office.date.season.name == "Advent":
            return {
                "sentence": "In the wilderness prepare the way of the Lord; make straight in the desert a highway for our God.",
                "traditional": "Prepare ye the way of the Lord, make straight in the desert a highway for our God.",
                "citation": "ISAIAH 40:3",
            }

        if self.office.date.season.name == "Christmastide":
            return {
                "sentence": "Fear not, for behold, I bring you good news of great joy that will be for all the people. For unto you is born this day in the city of David a Savior, who is Christ the Lord.",
                "traditional": "Fear not: for, behold, I bring you good tidings of great joy, which shall be to all people. For unto you is born this day in the city of David a Savior, which is Christ the Lord.",
                "citation": "LUKE 2:10-11",
            }

        if self.office.date.season.name == "Epiphanytide":
            return {
                "sentence": "From the rising of the sun to its setting my name will be great among the nations, and in every place incense will be offered to my name, and a pure offering. For my name will be great among the nations, says the Lord of hosts.",
                "traditional": "For from the rising of the sun even unto the going down of the same my name shall be great among the Gentiles; and in every place incense shall be offered unto my name, and a pure offering: for my name shall be great among the heathen, saith the Lord of hosts.",
                "citation": "MALACHI 1:11",
            }

        if (
            "Ascension" in self.office.date.primary.name
            or len(self.office.date.all) > 1
            and "Ascension" in self.office.date.all[1].name
        ):
            return {
                "sentence": "Since then we have a great high priest who has passed through the heavens, Jesus, the Son of God, let us hold fast our confession. Let us then with confidence draw near to the throne of grace, that we may receive mercy and find grace to help in time of need.",
                "traditional": "Seeing then that we have a great high priest, that is passed into the heavens, Jesus the Son of God, let us hold fast our profession. Let us therefore come boldly unto the throne of grace, that we may obtain mercy, and find grace to help in time of need.",
                "citation": "HEBREWS 4:14, 16",
            }

        if self.office.date.primary.name == "The Day of Pentecost":
            return {
                "sentence": "You will receive power when the Holy Spirit has come upon you, and you will be my witnesses in Jerusalem and in all Judea and Samaria, and to the end of the earth.",
                "traditional": "Ye shall receive power, after that the Holy Ghost is come upon you: and ye shall be witnesses unto me both in Jerusalem, and in all Judaea, and in Samaria, and unto the uttermost part of the earth.",
                "citation": "ACTS 1:8",
            }

        if self.office.date.primary.name == "Trinity Sunday":
            return {
                "sentence": "Holy, holy, holy, is the Lord God Almighty, who was and is and is to come!",
                "traditional": "Holy, holy, holy, is the Lord God Almighty, which was, and is, and is to come.",
                "citation": "REVELATION 4:8",
            }

        if self.office.date.season.name == "Eastertide":
            return {
                "sentence": "If then you have been raised with Christ, seek the things that are above, where Christ is, seated at the right hand of God.",
                "traditional": "If ye then be risen with Christ, seek those things which are above, where Christ sitteth on the right hand of God.",
                "citation": "COLOSSIANS 3:1",
            }

        if self.office.date.date.weekday() == 6:
            return {
                "sentence": "Grace to you and peace from God our Father and the Lord Jesus Christ.",
                "traditional": "Grace be unto you and peace, from God our Father, and from the Lord Jesus Christ.",
                "citation": "PHILIPPIANS 1:2",
            }

        if self.office.date.date.weekday() == 0:
            return {
                "sentence": "I was glad when they said unto me, “We will go into the house of the Lord.",
                "traditional": "I was glad when they said unto me, We will go into the house of the Lord.",
                "citation": "PSALM 122:1",
            }

        if self.office.date.date.weekday() == 1:
            return {
                "sentence": "Let the words of my mouth and the meditation of my heart be always acceptable in your sight, O Lord, my rock and my redeemer.",
                "traditional": "Let the words of my mouth, and the meditation of my heart, be alway acceptable in your sight, O Lord, my strength and my redeemer.",
                "citation": "PSALM 19:14",
            }

        if self.office.date.date.weekday() == 2:
            return {
                "sentence": "The Lord is in his holy temple; let all the earth keep silence before him.",
                "traditional": "The Lord is in his holy temple: let all the earth keep silence before him.",
                "citation": "HABAKKUK 2:20",
            }

        if self.office.date.date.weekday() == 3:
            return {
                "sentence": "O send out your light and your truth, that they may lead me, and bring me to your holy hill, and to your dwelling.",
                "traditional": "O send out thy light and thy truth, that they may lead me, and bring me unto thy holy hill, and to thy dwelling",
                "citation": "PSALM 43:3",
            }

        if self.office.date.date.weekday() == 4:
            return {
                "sentence": "Thus says the One who is high and lifted up, who inhabits eternity, whose name is Holy: “I dwell in the high and holy place, and also with him who is of a contrite and lowly spirit, to revive the spirit of the lowly, and to revive the heart of the contrite.”",
                "traditional": "Thus saith the high and lofty One that inhabiteth eternity, whose name is Holy; I dwell in the high and holy place, with him also that is of a contrite and humble spirit, to revive the spirit of the humble, and to revive the heart of the contrite ones.",
                "citation": "ISAIAH 57:15",
            }

        if self.office.date.date.weekday() == 5:
            return {
                "sentence": "The hour is coming, and is now here, when the true worshipers will worship the Father in spirit and truth, for the Father is seeking such people to worship him.",
                "traditional": "The hour cometh, and now is, when the true worshipers shall worship the Father in spirit and in truth: for the Father seeketh such to worship him.",
                "citation": "JOHN 4:23",
            }

    def get_lines(self):
        sentence = self.get_sentence()
        style = self.office.settings["language_style"]
        text = sentence["traditional"] if style == "traditional" else sentence["sentence"]
        # Translate the opening sentence if Chinese is selected
        text = self.t(text)
        return [
            Line("Opening Sentence", "heading"),
            Line(text, "leader"),
            Line(sentence["citation"], "citation"),
        ]


class Office(object):
    tag = "office"

    def __init__(self, request, year, month, day):

        self.settings = Settings(request)

        self.date = get_calendar_date("{}-{}-{}".format(year, month, day))

        try:
            self.office_readings = HolyDayOfficeDay.objects.get(commemoration=self.date.primary)
        except (HolyDayOfficeDay.DoesNotExist, ValueError):
            self.office_readings = StandardOfficeDay.objects.get(month=self.date.date.month, day=self.date.date.day)

        self.thirty_day_psalter_day = ThirtyDayPsalterDay.objects.get(day=self.date.date.day)

    @cached_property
    def readings(self):
        passages = Scripture.objects.filter(
            passage__in=[
                self.office_readings.mp_reading_1,
                self.office_readings.mp_reading_1_abbreviated,
                self.office_readings.mp_reading_2,
                self.office_readings.ep_reading_1,
                self.office_readings.ep_reading_1_abbreviated,
                self.office_readings.ep_reading_2,
            ]
        ).all()
        return {passage.passage: passage for passage in passages if passage}

    def get_modules(self):
        raise NotImplementedError("You must implement this method.")


class Confession(Module):
    name = "Confession of Sin"

    def get_intro_lines(self):
        language_style = self.office.settings["language_style"]
        setting = self.office.settings["confession"]
        fast = self.office.date.fast_day
        long = (setting == "long") or (setting == "long-on-fast" and fast)
        if long:
            return (
                self._ftl("confession_intro_long_traditional") + [Line("", "spacer")]
                if language_style == "traditional"
                else self._ftl("confession_intro_long") + [Line("", "spacer")]
            )
        return self._ftl("confession_intro_short") + [
            Line("Silence is kept. All kneeling, the Officiant and People say", "rubric", silence_after=6)
        ]

    def get_body_lines(self):
        language_style = self.office.settings["language_style"]
        return (
            self._ftl("confession_body_traditional")
            if language_style == "traditional"
            else self._ftl("confession_body")
        )

    def get_absolution_lines(self):
        language_style = self.office.settings["language_style"]
        lay = self.office.settings["absolution"] == "lay"
        if lay:
            return (
                self._ftl("confession_absolution_lay_traditional")
                if language_style == "traditional"
                else self._ftl("confession_absolution_lay")
            )
        setting = self.office.settings["confession"]
        fast = self.office.date.fast_day
        long = (setting == "long") or (setting == "long-on-fast" and fast)
        if long:
            return (
                self._ftl("confession_absolution_long_traditional")
                if language_style == "traditional"
                else self._ftl("confession_absolution_long")
            )
        return (
            self._ftl("confession_absolution_short_traditional")
            if language_style == "traditional"
            else self._ftl("confession_absolution_short")
        )

    def get_lines(self):
        return (
            [Line("Confession of Sin", "heading")]
            + [Line("The Officiant says to the People", "rubric")]
            + self.get_intro_lines()
            + self.get_body_lines()
            + self.get_absolution_lines()
        )


class Preces(Module):
    name = "Preces"

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        file = "preces_traditional" if language_style == "traditional" else "preces"
        return self._ftl(file)


class MPInvitatory(Module):
    name = "Invitatory"

    @cached_property
    def antiphon(self):
        if "Presentation" in self.office.date.primary.name or "Annunciation" in self.office.date.primary.name:
            return {
                "first_line": "The Word was made flesh and dwelt among us:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "The Word was made flesh and dwelt among us: *",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.primary.name == "The Day of Pentecost":
            return {
                "first_line": "Alleluia. The Spirit of the Lord renews the face of the earth:",
                "second_line": "O come, let us adore him. Alleluia.",
                "first_line_traditional": "Alleluia. The Spirit of the Lord filleth the world: *",
                "second_line_traditional": "O come, let us adore him. Alleluia.",
            }

        if self.office.date.primary.name == "Trinity Sunday":
            return {
                "first_line": "Father, Son, and Holy Spirit, one God:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "Father, Son, and Holy Ghost, one God: * ",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.primary.name == "Easter Day":
            return {
                "first_line": "Alleluia. The Lord is risen indeed:",
                "second_line": "O come, let us adore him. Alleluia.",
                "first_line_traditional": "Alleluia. The Lord is risen indeed: *",
                "second_line_traditional": "O come, let us adore him. Alleluia.",
            }

        if (
            "Ascension" in self.office.date.primary.name
            or len(self.office.date.all) > 1
            and "Ascension" in self.office.date.all[1].name
        ):
            return {
                "first_line": "Alleluia. Christ the Lord has ascended into heaven:",
                "second_line": "O come, let us adore him. Alleluia.",
                "first_line_traditional": "Alleluia. Christ the Lord ascendeth into heaven: *",
                "second_line_traditional": "O come, let us adore him. Alleluia.",
            }

        if self.office.date.primary.name == "The Transfiguration of Our Lord Jesus Christ":
            return {
                "first_line": "The Lord has shown forth his glory:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "The Lord hath manifested forth his glory:",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.primary.name == "All Saints’ Day":
            return {
                "first_line": "The Lord is glorious in his saints:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "The Lord hath manifested forth his glory: * ",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.primary.rank.name == "HOLY_DAY" and self.office.date.primary.name not in (
            "The Circumcision and Holy Name of our Lord Jesus Christ",
            "The Visitation of the Virgin Mary to Elizabeth and Zechariah",
            "Holy Cross Day",
            "The Holy Innocents",
        ):
            return {
                "first_line": "The Lord is glorious in his saints:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "The Lord is glorious in his saints: *",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.season.name == "Lent" or self.office.date.season.name == "Holy Week":
            return {
                "first_line": "The Lord is full of compassion and mercy:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "The Lord is full of compassion and mercy: *",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.season.name == "Advent":
            return {
                "first_line": "Our King and Savior now draws near:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "Our King and Savior draweth nigh: *",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.season.name == "Christmastide":
            return {
                "first_line": "Alleluia, to us a child is born:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "Alleluia, unto us a child is born: *",
                "second_line_traditional": "O come, let us adore him. Alleluia.",
            }

        if self.office.date.season.name == "Epiphanytide":
            return {
                "first_line": "The Lord has shown forth his glory:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "The Lord hath manifested forth his glory: *",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.season.name == "Eastertide":
            for commemoration in self.office.date.all:
                if "Ascension Day" in commemoration.name:
                    return {
                        "first_line": "Alleluia. Christ the Lord has ascended into heaven:",
                        "second_line": "O come, let us adore him.",
                        "first_line_traditional": "Alleluia. Christ the Lord ascendeth into heaven: *",
                        "second_line_traditional": "O come, let us adore him. Alleluia.",
                    }

            return {
                "first_line": "Alleluia. The Lord is risen indeed:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "Alleluia. The Lord is risen indeed: *",
                "second_line_traditional": "O come, let us adore him. Alleluia.",
            }

        if self.office.date.date.weekday() in [0, 3, 6]:
            return {
                "first_line": "The earth is the Lord’s for he made it: ",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "The earth is the Lord’s for he made it: *",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.date.weekday() in [1, 4]:
            return {
                "first_line": "Worship the Lord in the beauty of holiness:",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "Worship the Lord in the beauty of holiness: *",
                "second_line_traditional": "O come, let us adore him.",
            }

        if self.office.date.date.weekday() in [2, 5]:
            return {
                "first_line": "The mercy of the Lord is everlasting: ",
                "second_line": "O come, let us adore him.",
                "first_line_traditional": "The mercy of the Lord is everlasting: *",
                "second_line_traditional": "O come, let us adore him.",
            }

    def rotating(self):
        if "Easter Day" in self.office.date.primary.name or "Easter Week" in self.office.date.primary.name:
            return ("pascha_nostrum", "pascha_nostrum")

        if self.office.date.season.name == "Eastertide":
            if self.office.date.date.timetuple().tm_yday % 3 == 0:
                return ("pascha_nostrum", "pascha_nostrum")

        if self.office.date.date.timetuple().tm_yday % 2 == 0:
            thirty_day = "jubilate"
            sixty_day = "jubilate"
            if "100" in self.office.office_readings.mp_psalms.split(","):
                sixty_day = "venite"

            if "100" in self.office.thirty_day_psalter_day.mp_psalms.split(","):
                thirty_day = "venite"
        else:
            thirty_day = "venite"
            sixty_day = "venite"
            if "95" in self.office.office_readings.mp_psalms.split(","):
                sixty_day = "jubilate"

            if "95" in self.office.thirty_day_psalter_day.mp_psalms.split(","):
                thirty_day = "jubilate"

        return (thirty_day, sixty_day)

    def venite_most_days(self):
        if "Easter Day" in self.office.date.primary.name or "Easter Week" in self.office.date.primary.name:
            return ("pascha_nostrum", "pascha_nostrum")

        thirty_day = "venite"
        sixty_day = "venite"

        if "95" in self.office.office_readings.mp_psalms.split(","):
            sixty_day = "jubilate"

        if "95" in self.office.thirty_day_psalter_day.mp_psalms.split(","):
            thirty_day = "jubilate"

        return (thirty_day, sixty_day)

    def jubilate_on_sundays_and_feasts(self):
        if "Easter Day" in self.office.date.primary.name or "Easter Week" in self.office.date.primary.name:
            return ("pascha_nostrum", "pascha_nostrum")

        if self.office.date.season.name == "Eastertide" and self.office.date.primary.rank.name in (
            "PRINCIPAL_FEAST",
            "SUNDAY",
            "HOLY_DAY",
        ):
            return ("pascha_nostrum", "pascha_nostrum")

        if self.office.date.primary.rank.name in ("PRINCIPAL_FEAST", "SUNDAY", "HOLY_DAY"):
            thirty_day = "jubilate"
            sixty_day = "jubilate"

            if "100" in self.office.office_readings.mp_psalms.split(","):
                sixty_day = "venite"
            if "100" in self.office.thirty_day_psalter_day.mp_psalms.split(","):
                thirty_day = "venite"
            return (thirty_day, sixty_day)

        thirty_day = "venite"
        sixty_day = "venite"

        if "95" in self.office.office_readings.mp_psalms.split(","):
            sixty_day = "jubilate"

        if "95" in self.office.thirty_day_psalter_day.mp_psalms.split(","):
            thirty_day = "jubilate"

        return (thirty_day, sixty_day)

    def celebratory_always(self):
        if self.office.date.season.name == "Eastertide":
            return ("pascha_nostrum", "pascha_nostrum")

        thirty_day = "jubilate"
        sixty_day = "jubilate"

        if "100" in self.office.office_readings.mp_psalms.split(","):
            sixty_day = "venite"
        if "100" in self.office.thirty_day_psalter_day.mp_psalms.split(","):
            thirty_day = "venite"
        return (thirty_day, sixty_day)

    def get_canticle_filename(self):
        setting = self.office.settings["morning_prayer_invitatory"]
        canticles = self.venite_most_days()
        if setting == "invitatory_jubilate_on_feasts":
            canticles = self.jubilate_on_sundays_and_feasts()
        if setting == "invitatory_rotating":
            canticles = self.rotating()
        if setting == "celebratory_always":
            canticles = self.celebratory_always()

        canticle = canticles[1]
        if self.office.settings["psalter"] == "30":
            canticle = canticles[0]

        lent = self.office.date.season.name == "Lent" or self.office.date.season.name == "Holy Week"
        if canticle == "venite" and lent:
            canticle = "venite_lent"

        return canticle

    def get_lines(self):
        filename = self.get_canticle_filename()
        language_style = self.office.settings["language_style"]
        if language_style == "traditional":
            filename += "_traditional"
        if filename != "pascha_nostrum":
            first_line_field = "first_line_traditional" if language_style == "traditional" else "first_line"
            second_line_field = "second_line_traditional" if language_style == "traditional" else "second_line"
            canticle = self._ftl(filename)
            canticle_heading = canticle[:3]
            canticle_body = canticle[3:]
            return (
                canticle_heading
                + [Line(self.antiphon[first_line_field], "leader"), Line(self.antiphon[second_line_field])]
                + canticle_body
                + [Line(self.antiphon[first_line_field], "leader"), Line(self.antiphon[second_line_field])]
            )
        return self._ftl(filename)


class EPInvitatory(Module):
    name = "Invitatory"

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        file = "phos_hilaron_traditional" if language_style == "traditional" else "phos_hilaron"
        return self._ftl(file)


class ReadingModule(Module):
    def remove_headings_if_needed(self, text):
        # The citation above the reading already names the chapter.
        text = Scripture.without_opening_chapter_number(text)
        if self.office.settings.get("reading_verse_numbers", "show") == "hide":
            text = Scripture.no_verse_numbers(text)
        reading_headings = self.office.settings["reading_headings"] == "on"
        if reading_headings:
            return text

        return Scripture.no_headings(text)

    def audio(self, passage, testament):
        if testament == "DC":
            return None
        reading_audio = self.office.settings["reading_audio"] == "on"
        if not reading_audio:
            return None
        passage = quote(passage)
        return '<iframe src="https://www.esv.org/audio-player/{}" style="border: 0; width: 100%; height: 109px;"></iframe>'.format(
            passage
        )

    @staticmethod
    def closing(testament):
        return "The Word of the Lord." if testament != "DC" else "Here ends the Reading."

    @staticmethod
    def closing_response(testament):
        return "Thanks be to God." if testament != "DC" else None

    @cached_property
    def has_mass_reading(self):
        return self.office.date.primary.rank.precedence_rank <= 4

    def get_mass_reading_lines(self, reading):
        translation = self.bible_translation
        abbreviated = self.office.settings["reading_length"] == "abbreviated"
        if abbreviated or not reading.short_text:
            text = Scripture.objects.get(passage=reading.long_citation)
            citation = reading.long_citation
        else:
            print(reading.long_citation, reading.short_citation)
            text = Scripture.objects.get(passage=reading.short_citation)
            citation = reading.short_citation

        text = getattr(text, translation)
        text = self.remove_headings_if_needed(text)
        voice = GenericDailyOfficeSerializer.reading_voice(text)
        text = GenericDailyOfficeSerializer.handle_html(text, html=True, no_generate=True, voice=voice)

        lines = [
            Line(citation, "subheading"),
            Line(self.audio(citation, reading.testament), "html"),
            Line(passage_to_citation(citation, language=self.language), "reader"),
            Line("", "spacer"),
            Line(text, "html", silence_before=1.3),
            Line("", "spacer"),
            Line(self.closing(reading.testament), "reader", silence_before=1.3),
            Line(self.closing_response(reading.testament), "congregation"),
        ]
        for line in lines:
            if line and line["line_type"] in {"reader", "html"}:
                line["audio_voice"] = voice
        return [line for line in lines if line and (line["content"] or line["line_type"] == "spacer")]

    def get_reading(self, field, abbreviated=False, translation="esv", text_only=False, selection=None):
        if selection:
            passage = selection.passage
            text = selection.text
            testament = selection.testament
            actual_translation = selection.translation
        else:
            selected_field = field
            if abbreviated and getattr(self.office.office_readings, field + "_abbreviated", None):
                selected_field += "_abbreviated"
            passage = getattr(self.office.office_readings, selected_field)
            text_obj = self.office.readings[passage]
            text, actual_translation = scripture_translation(text_obj, translation)
            testament = getattr(self.office.office_readings, field + "_testament")
        subheading = passage
        citation = passage_to_citation(passage, language=self.language)
        closing = self.closing(testament)
        closing_response = self.closing_response(testament)

        text = self.remove_headings_if_needed(text)

        voice = GenericDailyOfficeSerializer.reading_voice(text)
        text = GenericDailyOfficeSerializer.handle_html(
            text,
            html=True,
            no_generate=True,
            id=f"{self.get_safe_name()}_ad0aad27-4e5d-5ce3-8947-2bef1e5a5586",
            voice=voice,
        )

        if text_only:
            return text

        lines = [
            Line(subheading, "subheading"),
            Line(self.audio(passage, testament) if not selection or actual_translation == "esv" else None, "html"),
            Line(citation, "reader"),
            Line("", "spacer"),
            Line(
                text,
                "html",
            ),
            Line("", "spacer"),
            Line(closing, "reader"),
            Line(closing_response, "congregation"),
        ]
        for line in lines:
            if line and line["line_type"] in {"reader", "html"}:
                line["audio_voice"] = voice
        return [line for line in lines if line and (line["content"] or line["line_type"] == "spacer")]

    def get_mass_reading(self, number):
        if not self.has_mass_reading:
            return []
        number = number + 1 if number > 1 else number
        for reading in self.office.date.mass_readings:
            if reading.reading_number == number:
                return self.get_mass_reading_lines(reading)
        return []

    def abbreviated_mass_reading(self, number):
        if not self.has_mass_reading:
            return []

        for reading in self.office.date.mass_readings:
            if reading.reading_number == number:
                if not reading.short_citation:
                    return self.get_mass_reading(number)
                return self.get_mass_reading_lines(reading)
        return []

    def get_lines_for_reading(self, office="mp", number=1):
        reading_cycle = self.office.settings["reading_cycle"]
        reading_length = self.office.settings["reading_length"]
        lectionary = self.office.settings["lectionary"]
        translation = self.bible_translation
        if lectionary == "mass-readings" and self.has_mass_reading:
            return (
                self.abbreviated_mass_reading(number)
                if reading_length == "abbreviated"
                else self.get_mass_reading(number)
            )

        if number > 2:
            return None

        abbreviated = reading_length == "abbreviated"
        selection = None
        if number == 1:
            selection = alternate_first_lesson(
                self.office.office_readings,
                office,
                self.office.settings,
                self.office.date.date.year,
                translation,
                abbreviated,
            )
        if int(reading_cycle) == 2:
            office = "ep" if self.office.date.date.year % 2 == 0 else "mp"

        reading_field = "{}_reading_{}".format(office, number)
        return self.get_reading(reading_field, abbreviated, translation, selection=selection)


class MPFirstReading(ReadingModule):
    name = "First Reading"

    def get_lines(self):
        reading_heading = [Line("The First Lesson", line_type="heading")]
        return reading_heading + self.get_lines_for_reading("mp", 1)


class EPFirstReading(ReadingModule):
    name = "First Reading"

    def get_lines(self):
        reading_heading = [Line("The First Lesson", line_type="heading")]
        return reading_heading + self.get_lines_for_reading("ep", 1)


class CanticleModule(Module):
    def get_antiphon(self):
        if self.office.date.date.month != 12:
            return None
        antiphon_style = self.office.settings.get("o_antiphons", "hymn")
        if antiphon_style == "paraphrase":
            antiphon_style = "hymn"
        if antiphon_style == "literal":
            antiphon_style = "english"
        if antiphon_style not in ["latin", "english", "hymn", "none"]:
            antiphon_style = "hymn"
        if antiphon_style == "none":
            return ""
        antiphons = {
            "16": {
                "latin": "O Sapientia, quae ex ore Altissimi prodiisti, attingens a fine usque ad finem, fortiter suaviterque disponens omnia: veni ad docendum nos viam prudentiae.",
                "english": "O Wisdom, who came from the mouth of the Most High, reaching from end to end and ordering all things mightily and sweetly: come, and teach us the way of prudence.",
                "hymn": "O come, thou Wisdom from on high who orderest all things mightily; to us the path of knowledge show, and teach us in her ways to go. Rejoice! Rejoice! Emmanuel shall come to thee, O Israel.",
                "citation": "Isaiah 11:2-3, 28:29",
            },
            "17": {
                "latin": "O Adonai, et Dux domus Israel, qui Moysi in igne flammae rubi apparuisti, et ei in Sina legem dedisti: veni ad redimendum nos in brachio extento.",
                "english": "O Lord and Ruler of the house of Israel, who appeared to Moses in the flame of the burning bush and gave him the law on Sinai: come, and redeem us with outstretched arms.",
                "hymn": "O come, O come, thou Lord of might, who to thy tribes on Sinai's height in ancient times didst give the law, in cloud, and majesty, and awe. Rejoice! Rejoice! Emmanuel shall come to thee, O Israel.",
                "citation": "Isaiah 11:4-5, 33:22",
            },
            "18": {
                "latin": "O Radix Jesse, qui stas in signum populorum, super quem continebunt reges os suum, quem Gentes deprecabuntur: veni ad liberandum nos, jam noli tardare.",
                "english": "O Root of Jesse, that stands for an ensign of the people, before whom the kings keep silence and unto whom the Gentiles shall make supplication: come, to deliver us, and tarry not.",
                "hymn": "O come, through Branch of Jesse's tree, free them from Satan's tyranny that trust thy mighty power to save, and give them victory oer' the grave. Rejoice! Rejoice! Emmanuel shall come to thee, O Israel.",
                "citation": "Isaiah 11:1, 10",
            },
            "19": {
                "latin": "O clavis David, et sceptrum domus Israel: qui aperis, et nemo claudit; claudis, et nemo aperit: veni, et educ vinctum de domo carceris, sedentem in tenebris.",
                "english": "O Key of David, and scepter of the house of Israel, who opens and no man shuts, who shuts and no man opens: come, and lead forth the captive who sits in the shadows from his prison.",
                "hymn": "O come, though Key of David, come, and open wide our heavenly home; make safe the way that leads on high, and close the path to misery. Rejoice! Rejoice! Emmanuel shall come to thee, O Israel.",
                "citation": "Isaiah 9:6, 22:22.",
            },
            "20": {
                "latin": "O Oriens, splendor lucis æternæ, et sol justitiæ: veni, et illumina sedentes in tenebris, et umbra mortis.",
                "english": "O dawn of the east, brightness of light eternal, and sun of justice: come, and enlighten those who sit in darkness and in the shadow of death.",
                "hymn": "O come, thou Dayspring from on high, and cheer us by thy drawing night; disperse the gloomy clouds of night, and death's dark shadow put to flight. Rejoice! Rejoice! Emmanuel shall come to thee, O Israel.",
                "citation": "Isaiah 9:2",
            },
            "21": {
                "latin": "O Rex Gentium, et desideratus earum, lapisque angularis, qui facis utraque unum: veni, et salva hominem, quem de limo formasti.",
                "english": "O King of the gentiles and their desired One, the cornerstone that makes both one: come, and deliver man, whom you formed out of the dust of the earth.",
                "hymn": "O come, Desire of nations, bind in one the hearts of all mankind; bid thou our sad divisions cease, and be thyself our King of Peace. Rejoice! Rejoice! Emmanuel shall come to thee, O Israel.",
                "citation": "Isaiah 2:4, 9:7",
            },
            "22": {
                "latin": "O Emmanuel, Rex et legifer noster, exspectatio gentium, et Salvator earum: veni ad salvandum nos Domine Deus noster.",
                "english": "O Emmanuel, God with us, our King and lawgiver, the expected of the nations and their Savior: come to save us, O Lord our God.",
                "hymn": "O come, O come, Emmanuel, and ransom captive Israel, that mourns in lonley exile here until the Sod of God appear. Rejoice! Rejoice! Emmanuel shall come to thee, O Israel.",
                "citation": "Isaiah 7:14",
            },
            "23": {
                "latin": "O Virgo virginum, quomodo fiet istud? Quia nec primam similem visa es nec habere sequentem. Filiae Jerusalem, quid me admiramini? Divinum est mysterium hoc quod cernitis.",
                "english": "O Virgin of virgins, how shall this be? For neither before you was any like you, nor shall there be after. Daughters of Jerusalem, why do you marvel at me? The thing which you behold is a divine mystery.",
                "hymn": "O Virgin great! How shall this be? For none before nor hence were like to thee; Why, Salem’s daughters, marvel ye? Behold, a heav’nly mystery! Rejoice! Rejoice! Emmanuel shall come to thee, O Israel.",
                "citation": "",
            },
        }

        index = str(self.office.date.date.day)
        try:
            return antiphons[index][antiphon_style]
        except KeyError:
            return None

    def rubric(self):
        return Line("The following Canticle is sung or said, all standing", line_type="rubric")

    def gloria_lines(self, data, as_psalm=False):
        if as_psalm or not data.gloria:
            return []
        language_style = self.office.settings["language_style"]
        file = "gloria_patri_traditional" if language_style == "traditional" else "gloria_patri"
        return self._ftl(file)

    def get_canticle(self, data, antiphon=False, as_psalm=False):
        # check if data is a tuple
        if isinstance(data, tuple):
            psalter = self.office.settings["psalter"]
            if str(psalter) == "30":
                data = data[0]
            else:
                data = data[1]
        language_style = self.office.settings["language_style"]
        template = data.template.replace("html", "csv")
        if language_style == "traditional":
            template = template.replace(".csv", "_traditional.csv")

        if antiphon:
            antiphon = self.get_antiphon()
            if antiphon:
                return (
                    [
                        Line(data.latin_name, "heading"),
                        Line(data.english_name, "subheading"),
                        self.rubric(),
                    ]
                    + [Line(antiphon, "congregation")]
                    + [Line("", "spacer")]
                    + self._ftl(template)
                    + [
                        Line(self.t(data.citation), "citation"),
                    ]
                    + self.gloria_lines(data, as_psalm=as_psalm)
                    + [Line("", "spacer")]
                    + [Line(antiphon, "congregation")]
                )
        return (
            [
                Line("The Psalms or Canticle Appointed", "heading") if as_psalm else Line(""),
                Line(data.latin_name, "heading" if not as_psalm else "subheading"),
                Line(data.english_name, "subheading"),
                self.rubric(),
            ]
            + self._ftl(template)
            + [
                Line(self.t(data.citation), "citation"),
            ]
            + self.gloria_lines(data, as_psalm=as_psalm)
        )


class MPFirstCanticle(CanticleModule):
    name = "First Canticle"

    def get_lines(self):
        rotation = self.office.settings["canticle_rotation"]

        if rotation == "1979":
            data = BCP1979CanticleTable().get_mp_canticle_1(self.office.date)
        elif rotation == "2011":
            data = REC2011CanticleTable().get_mp_canticle_1(self.office.date)
        else:
            data = DefaultCanticles().get_mp_canticle_1(self.office.date)
        return self.get_canticle(data)


class MPPsalms(CanticleModule, ReadingModule):
    name = "Psalms"
    attribute = "mp_psalms"

    @staticmethod
    def heading(citations):
        return "The Psalm{} Appointed".format("s" if len(citations) > 1 else "")

    def mass(self):
        pass

    def thirty_days(self):
        psalms = getattr(self.office.thirty_day_psalter_day, self.attribute)
        citations = psalms.split(",")
        heading = self.heading(citations)
        language_style = self.office.settings["psalm_translation"]
        psalm_style = self.office.settings["psalm_style"]
        psalms = get_psalms(
            psalms,
            api=True,
            verse_numbers=self.show_verse_numbers,
            language_style=language_style,
            headings=psalm_style,
            display_language=self.language,
        )

        return [Line(heading, "heading"), Line("Thirty Day Cycle", "subheading")] + psalms

    def sixty_days(self):
        psalms = getattr(self.office.office_readings, self.attribute)
        psalms = psalms.split("or")

        if len(psalms) > 1:
            if (self.office.date.date.year % 2) == 0:
                psalms = psalms[0]
            else:
                psalms = psalms[1]
        else:
            psalms = psalms[0]

        citations = psalms.split(",")
        heading = self.heading(citations)
        language_style = self.office.settings["psalm_translation"]
        psalm_style = self.office.settings["psalm_style"]
        psalms = get_psalms(
            psalms,
            api=True,
            verse_numbers=self.show_verse_numbers,
            language_style=language_style,
            headings=psalm_style,
            display_language=self.language,
        )

        return [Line(heading, "heading"), Line("Sixty Day Cycle", "subheading")] + psalms

    def mass_psalms(self):
        mass_psalm = None
        for reading in self.office.date.mass_readings:
            if reading.reading_type == "psalm":
                if reading.long_citation == "ISAIAH 12:2-6":
                    return self.get_canticle(S8(), as_psalm=True)
                if reading.long_citation == "LUKE 1:46-55":
                    return self.get_canticle(EP1(), as_psalm=True)
                if "Psalm" not in reading.long_citation:
                    return [Line(reading.long_text, "html")]
                mass_psalm = reading.long_citation.replace("Psalms", "").replace("Psalm", "").strip()
                break
        if not mass_psalm:
            return None

        heading = self.heading(mass_psalm)
        language_style = self.office.settings["psalm_translation"]
        psalm_style = self.office.settings["psalm_style"]
        psalms = get_psalms(
            mass_psalm,
            api=True,
            verse_numbers=self.show_verse_numbers,
            language_style=language_style,
            headings=psalm_style,
            display_language=self.language,
        )
        return [Line(heading, "heading"), Line("Sunday & Holy Day Psalms", "subheading")] + psalms

    def get_psalm_lines(self):
        setting = self.office.settings["psalter"]
        lectionary = self.office.settings["lectionary"]
        if lectionary == "mass-readings" and self.has_mass_reading:
            mass_psalms = self.mass_psalms()
            if mass_psalms:
                return mass_psalms

        if setting == "60":
            return self.sixty_days()
        return self.thirty_days()

    def gloria_patri(self):
        language_style = self.office.settings["language_style"]
        file = "gloria_patri_traditional" if language_style == "traditional" else "gloria_patri"
        # Dialogue audio speaks the Gloria apart, so the last psalm of the day
        # sounds (and caches) the same as when another psalm follows it.
        return [Line("", "spacer", audio_break=True)] + self._ftl(file)

    def get_lines(self):
        return self.get_psalm_lines() + self.gloria_patri()


class EPPsalms(MPPsalms):
    attribute = "ep_psalms"


class EPFirstCanticle(CanticleModule):
    name = "First Canticle"

    def get_lines(self):
        rotation = self.office.settings["canticle_rotation"]

        if rotation == "1979":
            cant2 = BCP1979CanticleTable().get_ep_canticle_2(self.office.date)
            data = BCP1979CanticleTable().get_ep_canticle_1(self.office.date)
        elif rotation == "2011":
            cant2 = REC2011CanticleTable().get_ep_canticle_2(self.office.date, self.office.office_readings)
            data = REC2011CanticleTable().get_ep_canticle_1(self.office.date)
        else:
            cant2 = DefaultCanticles().get_ep_canticle_2(self.office.date)
            data = DefaultCanticles().get_ep_canticle_1(self.office.date)
        antiphon = False
        if data.latin_name.lower() == "magnificat":
            antiphon = True
        elif cant2.latin_name.lower() != "magnificat":
            antiphon = True
        return self.get_canticle(data, antiphon=antiphon)


class MPSecondCanticle(CanticleModule):
    name = "Second Canticle"

    def get_lines(self):
        rotation = self.office.settings["canticle_rotation"]

        if rotation == "1979":
            data = BCP1979CanticleTable().get_mp_canticle_2(self.office.date)
        elif rotation == "2011":
            data = REC2011CanticleTable().get_mp_canticle_2(self.office.date)
        else:
            data = DefaultCanticles().get_mp_canticle_2(self.office.date)
        return self.get_canticle(data)


class EPSecondCanticle(CanticleModule):
    name = "Second Canticle"

    def get_lines(self):
        rotation = self.office.settings["canticle_rotation"]
        if rotation == "1979":
            data = BCP1979CanticleTable().get_ep_canticle_2(self.office.date)
        elif rotation == "2011":
            data = REC2011CanticleTable().get_ep_canticle_2(self.office.date, self.office.office_readings)
        else:
            data = DefaultCanticles().get_ep_canticle_2(self.office.date)
        antiphon = False
        if not isinstance(data, tuple) and data.latin_name.lower() == "magnificat":
            antiphon = True
        return self.get_canticle(data, antiphon=antiphon)


class MPSecondReading(ReadingModule):
    name = "Second Reading"

    def get_lines(self):
        reading_heading = [Line("The Second Lesson", line_type="heading")]
        return reading_heading + self.get_lines_for_reading("mp", 2)


class EPSecondReading(ReadingModule):
    name = "Second Reading"

    def get_lines(self):
        reading_heading = [Line("The Second Lesson", line_type="heading")]
        return reading_heading + self.get_lines_for_reading("ep", 2)


class MPThirdReading(ReadingModule):
    name = "Third Reading"

    def get_lines(self):
        if not self.has_mass_reading:
            return None

        reading_heading = [Line("The Third Lesson", line_type="heading")]
        lines = self.get_lines_for_reading("mp", 3)
        if lines:
            return reading_heading + lines
        return None


class EPThirdReading(ReadingModule):
    name = "Third Reading"

    def get_lines(self):
        if not self.has_mass_reading:
            return None

        reading_heading = [Line("The Third Lesson", line_type="heading")]
        lines = self.get_lines_for_reading("ep", 3)
        if lines:
            return reading_heading + lines
        return None


class Creed(Module):
    name = "The Apostle's Creed"

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        file = "creed_traditional" if language_style == "traditional" else "creed"
        return [
            Line("The Apostles' Creed", "heading"),
            Line("Officiant and People together, all standing", "rubric"),
        ] + self._ftl(file)


class Prayers(Module):
    name = "The Prayers"

    def add_names(self, suffrages):
        names = self.get_names()
        for line in suffrages:
            line["content"] = line["content"].replace("[ ___________ ]", names)
        return suffrages

    def get_names(self):
        names = [
            feast.saint_name
            for feast in self.office.date.all_evening
            if hasattr(feast, "saint_name") and feast.saint_name
        ]
        names = ["the Blessed Virgin Mary"] + names
        num_names = len(names)
        names = ", ".join(names)
        if num_names > 1:
            names = names + ","
        return names

    def get_suffrages_file_name(self):
        language_style = self.office.settings["language_style"]
        if type(self.office) == MorningPrayer:
            return "suffrages_a_traditional" if language_style == "traditional" else "suffrages_a"
        suffrages_style = self.office.settings["suffrages"]
        if suffrages_style == "traditional":
            suffrages_file = "suffrages_a.csv"
        elif suffrages_style == "new":
            suffrages_file = "suffrages_b.csv"
        else:
            if self.office.date.date.timetuple().tm_yday % 2:
                suffrages_file = "suffrages_b.csv"
            else:
                suffrages_file = "suffrages_a.csv"
        return f"{suffrages_file}_traditional" if language_style == "traditional" else suffrages_file

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        our_father_style = self.office.settings["language_style_for_our_father"]
        if language_style == "traditional" or our_father_style == "traditional":
            kyrie_file = "kyrie_traditional.csv"
            pater_file = "pater_traditional.csv"
        else:
            kyrie_file = "kyrie_contemporary.csv"
            pater_file = "pater_contemporary.csv"

        pronoun = "thy" if language_style == "traditional" else "your"
        suffrages = self._ftl(self.get_suffrages_file_name())
        suffrages = self.add_names(suffrages)
        return (
            [
                Line("The Prayers", "heading"),
                Line("The Lord be with you.", "leader_dialogue", preface="Officiant"),
                Line(f"And with {pronoun} spirit.", "congregation_dialogue", preface="People"),
                Line("Let us pray.", "leader_dialogue", preface="Officiant"),
                Line("The People kneel or stand.", "rubric"),
            ]
            + self._ftl(kyrie_file)
            + [Line("Officiant and People", "rubric")]
            + self._ftl(pater_file)
            + suffrages
        )


class MPCollectOfTheDay(Module):
    name = "Collect(s) of the Day"
    attribute = "morning_prayer_collect"
    commemoration_attribute = "all"

    def get_collect(self, commemoration):
        style = self.office.settings["language_style"]
        collect = getattr(commemoration, self.attribute)
        lang = self.language
        # Use Chinese/Spanish text if available
        if (
            lang in ("chinese-traditional", "chinese-simplified")
            and hasattr(collect, "chinese_text_no_tags")
            and collect.chinese_text_no_tags
        ):
            return collect.chinese_text_no_tags
        if lang == "spanish" and hasattr(collect, "spanish_text_no_tags") and collect.spanish_text_no_tags:
            return collect.spanish_text_no_tags
        text = collect.traditional_text_no_tags if style == "traditional" else collect.text_no_tags
        text = adapt_christmas_collect(text, commemoration)
        return text

    def get_lines(self):
        collects = [
            [
                Line("Collect of the Day", "heading"),
                Line(commemoration.name_no_tags, "subheading"),
                Line(self.get_collect(commemoration), "leader"),
                Line("Amen.", "congregation"),
            ]
            for commemoration in getattr(self.office.date, self.commemoration_attribute)
            if getattr(commemoration, self.attribute)
        ]
        lines = [line for collect in collects for line in collect]
        return lines


class EPCollectOfTheDay(MPCollectOfTheDay):
    attribute = "evening_prayer_collect"
    commemoration_attribute = "all_evening"


class AdditionalCollects(Module):
    name = "Additional Collects"

    def __init__(self, office=None, include_mission=True):
        super().__init__(office)
        self.include_mission = include_mission

    def get_collects(self):
        return {}

    def get_weekly_collect(self):
        lines = []
        weekly_collect = self.pick_weekly_collect()
        weekly_collect["weekly"] = True
        collects = (weekly_collect,) + self.get_mission_collects() + self.get_extra_collects()
        language_style = self.office.settings["language_style"]
        for collect in collects:
            text = collect["traditional"] if language_style == "traditional" else collect["contemporary"]
            text = self.t(text)
            title = self.t(collect["title"])
            lines.append(Line(title, "heading"))
            if "weekly" in collect.keys() and collect["weekly"]:
                lines.append(Line(self.office.date.date.strftime("%A"), "subheading"))
            lines.append(Line(text, "leader"))
            lines.append(Line("Amen.", "congregation"))
        return lines

    def get_fixed_collect(self):
        lines = []
        language_style = self.office.settings["language_style"]

        for collect in self.pick_fixed_collects() + self.get_mission_collects() + self.get_extra_collects():
            text = collect["traditional"] if language_style == "traditional" else collect["contemporary"]
            text = self.t(text)
            title = self.t(collect["title"])
            lines.append(Line(title, "heading"))
            lines.append(Line(text, "leader"))
            lines.append(Line("Amen.", "congregation"))

        return lines

    def get_lines(self):
        collect_rotation = self.office.settings["collects"]
        if collect_rotation == "fixed":
            return self.get_fixed_collect()
        return self.get_weekly_collect()

    @cached_property
    def all_possible_collects(self):
        collects = Collect.objects.filter(tags__name=self.tag_name).distinct().all()
        results = {}
        mission_collects = []
        for collect in collects:
            key = collect.title.lower().replace("'", "")
            collect = {
                "title": collect.title,
                "contemporary": collect.text_no_tags,
                "traditional": collect.traditional_text_no_tags,
                "created": collect.created,
            }
            if collect["title"] == "A Prayer for Mission":
                mission_collects.append(collect)
            results[key] = collect
        return results, mission_collects

    @cached_property
    def possible_collects(self):
        results, mission_collects = self.all_possible_collects
        return results

    @cached_property
    def possible_mission_collects(self):
        results, mission_collects = self.all_possible_collects
        return mission_collects

    def get_mission_collects(self):
        # The Litany replaces the Prayer for Mission (BCP 2019, pp. 24 and 50).
        if not self.include_mission:
            return ()
        return (self.pick_mission_collect(),)

    def pick_mission_collect(self):
        day_of_year = self.office.date.date.timetuple().tm_yday
        collect_number = day_of_year % 3
        return self.possible_mission_collects[collect_number - 1]

    def get_extra_collects(self):
        extra_collects = self.office.settings["extra_collects"]
        if extra_collects:
            extra_collects = (
                {
                    "title": extra_collect.title,
                    "contemporary": extra_collect.text_no_tags,
                    "traditional": extra_collect.traditional_text_no_tags,
                }
                for extra_collect in extra_collects
            )
            return tuple(extra_collects)
        return ()


class MPAdditionalCollects(AdditionalCollects):
    tag_name = "Morning Prayer"

    def pick_fixed_collects(self):
        return (self.possible_collects["a collect for peace"], self.possible_collects["a collect for grace"])

    def pick_weekly_collect(self):
        day = self.office.date.date.weekday()
        if day == 0:
            return self.possible_collects["a collect for the renewal of life"]
        if day == 1:
            return self.possible_collects["a collect for peace"]
        if day == 2:
            return self.possible_collects["a collect for grace"]
        if day == 3:
            return self.possible_collects["a collect for guidance"]
        if day == 4:
            return self.possible_collects["a collect for endurance"]
        if day == 5:
            return self.possible_collects["a collect for sabbath rest"]
        if day == 6:
            return self.possible_collects["a collect for strength to await christs return"]


class EPAdditionalCollects(AdditionalCollects):
    tag_name = "Evening Prayer"

    def pick_fixed_collects(self):
        return (
            self.possible_collects["a collect for peace"],
            self.possible_collects["a collect for aid against perils"],
        )

    def pick_weekly_collect(self):
        day = self.office.date.date.weekday()
        if day == 0:
            return self.possible_collects["a collect for peace"]
        if day == 1:
            return self.possible_collects["a collect for aid against perils"]
        if day == 2:
            return self.possible_collects["a collect for protection"]
        if day == 3:
            return self.possible_collects["a collect for the presence of christ"]
        if day == 4:
            return self.possible_collects["a collect for faith"]
        if day == 5:
            return self.possible_collects["a collect for the eve of worship"]
        if day == 6:
            return self.possible_collects["a collect for resurrection hope"]


class ShowGreatLitanyMixin(object):
    @property
    def show_great_litany(self):
        if self.office_name == "evening_prayer":
            setting = self.office.settings["ep_great_litany"]
        else:
            setting = self.office.settings["mp_great_litany"]
        if setting in ["mp_litany_off", "ep_litany_off"]:
            return False
        if setting in ["mp_litany_everyday", "ep_litany_everyday"]:
            return True
        if setting in ["mp_litany_w_f_s", "ep_litany_w_f_s"]:
            return self.office.date.date.weekday() in [2, 4, 6]
        return False


class Intercessions(Module):
    name = "Intercessions, Thanksgivings, and Praise"

    def get_lines(self):
        return [
            Line("Intercessions, Thanksgivings, and Praise", "heading"),
            Line("The Officiant may invite the People to offer intercessions and thanksgivings.", "rubric"),
            Line("A hymn or anthem may be sung.", "rubric"),
            Line("Let us pause to offer our own intercessions and thanksgivings.", "speaker", silence_after=10),
        ]


class FinalPrayers(Module):
    name = "Final Prayers"

    def get_lines(self):
        general_thanksgiving = self.office.settings["general_thanksgiving"]
        chrysostom = self.office.settings["chrysostom"]

        lines = []

        language_style = self.office.settings["language_style"]
        file = "general_thanksgiving_traditional" if language_style == "traditional" else "general_thanksgiving"

        if general_thanksgiving == "on":
            lines = (
                lines
                + [
                    Line("The General Thanksgiving", "heading"),
                    Line("Officiant and People", "rubric"),
                ]
                + self._ftl(file)
            )

        language_style = self.office.settings["language_style"]
        file = "chrysostom_traditional" if language_style == "traditional" else "chrysostom"

        if chrysostom == "on":
            lines = (
                lines
                + [
                    Line("A Prayer of St. John Chrysostom", "heading"),
                ]
                + self._ftl(file)
            )

        return lines


class Dismissal(Module):
    name = "Dismissal"

    def get_fixed_grace(self):
        return {
            "officiant": "The grace of our Lord Jesus Christ, and the love of God, and the fellowship of the Holy Spirit, be with us all evermore.",
            "traditional": "The grace of our Lord Jesus Christ, and the love of God, and the fellowship of the Holy Ghost, be with us all evermore.",
            "people": "Amen.",
            "citation": "2 CORINTHIANS 13:14",
        }

    def get_grace(self):
        if self.office.date.date.weekday() in (6, 2, 5):
            return {
                "officiant": "The grace of our Lord Jesus Christ, and the love of God, and the fellowship of the Holy Spirit, be with us all evermore.",
                "traditional": "The grace of our Lord Jesus Christ, and the love of God, and the fellowship of the Holy Ghost, be with us all evermore.",
                "people": "Amen.",
                "citation": "2 CORINTHIANS 13:14",
            }
        if self.office.date.date.weekday() in (0, 3):
            return {
                "officiant": "May the God of hope fill us with all joy and peace in believing through the power of the Holy Spirit. ",
                "traditional": "May the God of hope fill us with all joy and peace in believing through the power of the Holy Ghost.",
                "people": "Amen.",
                "citation": "ROMANS 15:13",
            }

        if self.office.date.date.weekday() in (1, 4):
            return {
                "officiant": "Glory to God whose power, working in us, can do infinitely more than we can ask or imagine: Glory to him from generation to generation in the Church, and in Christ Jesus for ever and ever.",
                "traditional": "Glory to God whose power, working in us, can do infinitely more than we can ask or imagine: Glory to him from generation to generation in the Church, and in Christ Jesus for ever and ever.",
                "people": "Amen.",
                "citation": "EPHESIANS 3:20-21",
            }

    def get_lines(self):
        grace_rotation = self.office.settings["grace"]

        easter = self.office.date.season.name == "Eastertide"

        officiant = "Let us bless the Lord."
        people = "Thanks be to God."

        if easter:
            officiant = "Alleluia, alleluia. {}".format(officiant)
            people = "Alleluia, alleluia. {} ".format(people)

        lines = [
            Line("Dismissal and Grace", "heading"),
            Line(officiant, "leader_dialogue"),
            Line(people, "congregation_dialogue"),
        ]

        if grace_rotation == "fixed":
            grace = self.get_fixed_grace()
        else:
            grace = self.get_grace()

        language_style = self.office.settings["language_style"]
        part = "traditional" if language_style == "traditional" else "officiant"

        return (
            lines
            + [Line("", "spacer")]
            + [
                Line(self.t(grace[part]), "leader"),
                Line(self.t("Amen."), "congregation"),
                Line(self.t(grace["citation"]), "citation"),
            ]
        )


class GreatLitany(ShowGreatLitanyMixin, Module):
    office_name = "office"

    def get_names(self):
        feasts = self.office.date.all_evening if self.office_name == "evening_prayer" else self.office.date.all
        names = [feast.saint_name for feast in feasts if hasattr(feast, "saint_name") and feast.saint_name]
        names = ["the Blessed Virgin Mary"] + names
        names = ", ".join(names)
        return f"{names} and "

    def get_leaders(self):
        setting = self.office.settings["national_holidays"]
        if setting == "us":
            return "your servant Donald Trump, the President of the United States of America, "
        if setting == "canada":
            return "your servants His Majesty King Charles, the Sovereign, and Mark Carney, the Prime Minister of Canada, "
        return "your servant Donald Trump, the President of the United States of America, your servants His Majesty King Charles, the Sovereign, and Mark Carney, the Prime Minister of Canada, Claudia Sheinbaum Pardo, the president of Mexico, "

    def get_ending(self, style):
        # The Supplication replaces the versicle and collect, not the whole
        # conclusion (BCP 2019, pp. 97-98). Keep the existing full form default.
        if self.office.settings.get("great_litany_ending", "supplication") == "litany":
            template = (
                "great_litany_short_ending_traditional" if style == "traditional" else "great_litany_short_ending"
            )
            lines = self._ftl(template)
            if self.office.settings.get("chrysostom", "off") == "on":
                chrysostom_template = "chrysostom_traditional" if style == "traditional" else "chrysostom"
                chrysostom = (
                    [Line("A Prayer of St. John Chrysostom", "heading")]
                    + self._ftl(chrysostom_template)
                    + [Line("Amen.", "congregation")]
                )
                grace_index = max(index for index, line in enumerate(lines) if line.get("line_type") == "rubric") + 1
                lines[grace_index:grace_index] = chrysostom
            return lines

        template = "supplication_traditional" if style == "traditional" else "supplication"
        lines = self._ftl(template)
        if self.office.settings.get("chrysostom", "off") == "on":
            template = "supplication_optional_traditional" if style == "traditional" else "supplication_optional"
            lines += self._ftl(template)
        return lines

    def get_lines(self):
        if self.show_great_litany:
            style = self.office.settings["language_style"]
            kyrie = self._ftl("kyrie_contemporary") if style == "contemporary" else self._ftl("kyrie_traditional")
            pater = self._ftl("pater_contemporary") if style == "contemporary" else self._ftl("pater_traditional")
            template = "great_litany_traditional" if style == "traditional" else "great_litany"
            lines = (
                self._ftl(template)
                + [Line("", "spacer")]
                + kyrie
                + [Line("", "spacer")]
                + pater
                + [Line("", "spacer")]
                + self.get_ending(style)
            )
            for line in lines:
                line["content"] = line["content"].replace("[_____________ and] ", self.get_names())
                line["content"] = line["content"].replace("{{ names }}", self.get_names())
                line["content"] = line["content"].replace("{{ leaders }}", self.get_leaders())
                line["content"] = line["content"].replace(
                    "thy servant N., the President/Sovereign/Prime Minister, ", self.get_leaders()
                )
                line["content"] = line["content"].replace(
                    "your servant N, the President/Sovereign/Prime Minister, ", self.get_leaders()
                )
            return lines
        return None


class MPGreatLitany(GreatLitany):
    name = "Great Litany"

    office_name = "morning_prayer"


class EPGreatLitany(GreatLitany):
    name = "Great Litany"

    office_name = "evening_prayer"


class MorningPrayer(Office):
    name = "Morning Prayer"

    def get_modules(self):
        litany = MPGreatLitany(self)
        modules = [
            MPOpeningSentence(self),
            Confession(self),
            Preces(self),
            MPInvitatory(self),
            MPPsalms(self),
            MPFirstReading(self),
            MPFirstCanticle(self),
            MPSecondReading(self),
            MPSecondCanticle(self),
            MPThirdReading(self),
            Creed(self),
            Prayers(self),
            MPCollectOfTheDay(self),
            MPAdditionalCollects(self, include_mission=not litany.show_great_litany),
            litany,
        ]
        # When used here, the Litany concludes the Office (BCP 2019, pp. 24/50).
        if litany.show_great_litany:
            return modules
        return modules + [
            Intercessions(self),
            FinalPrayers(self),
            Dismissal(self),
        ]


class FamilyRubricSection(Module):
    name = "Rubrics"

    def get_lines(self):
        return [
            Line(
                "These devotions follow the basic structure of the Daily Office of the Church and are particularly appropriate for families with young children.",
                "rubric",
            ),
            Line(
                "The Reading and the Collect may be read by one person, and the other parts said in unison, or in some other convenient manner.",
                "rubric",
            ),
        ]


class FamilyMorningOpeningSentence(Module):
    name = "Opening Sentence"

    def get_lines(self):
        setting = self.office.settings["family-opening-sentence"]
        language_style = self.office.settings["language_style"]
        if language_style == "traditional":
            line = "O Lord, open thou my lips, and my mouth shall show forth thy praise."
        else:
            line = "O Lord, open my lips, and my mouth shall show forth your praise."
        if setting == "family-opening-sentence-fixed":
            return [
                Line("Opening Sentence", "heading"),
                Line(line, "leader"),
                Line("Psalm 51:15", "citation"),
            ]
        else:
            return MPOpeningSentence(self.office).get_lines()


class FamilyMiddayOpeningSentence(Module):
    name = "Opening Sentence"

    def get_lines(self):
        setting = self.office.settings["family-opening-sentence"]
        if setting == "family-opening-sentence-fixed":
            text = "Blessed be the God and Father of our Lord Jesus Christ, who has blessed us in Christ with every spiritual blessing in the heavenly places."
            language_style = self.office.settings["language_style"]
            if language_style == "traditional":
                text = "Blessed be the God and Father of our Lord Jesus Christ, who hath blessed us with all spiritual blessings in heavenly places in Christ."
            return [
                Line("Opening Sentence", "heading"),
                Line(
                    text,
                    "leader",
                ),
                Line("Ephesians 1:3", "citation"),
            ]
        else:
            return MPOpeningSentence(self.office).get_lines()


class FamilyEarlyEveningHymn(Module):
    name = "Hymn"

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        filename = "phos_hilaron_traditional" if language_style == "traditional" else "phos_hilaron"
        return self._ftl(filename)


class FamilyCloseOfDayHymn(Module):
    name = "Hymn"

    def get_lines(self):
        canticle = CanticleModule(self.office).get_canticle(EP2)
        canticle = [line for line in canticle if line["line_type"] != "rubric"]
        return canticle


class FamilyCloseOfDayClosingSentence(Module):
    name = "Closing Sentence"

    def get_lines(self):
        return [
            Line("Closing Sentence", "heading"),
            Line(
                "The almighty and merciful Lord, Father, Son, and Holy Spirit, bless us and keep us, this night and evermore.",
                "leader",
            ),
            Line("Amen.", "congregation"),
        ]


class FamilyEarlyEveningOpeningSentence(Module):
    name = "Opening Sentence"

    def get_lines(self):
        setting = self.office.settings["family-opening-sentence"]
        language_style = self.office.settings["language_style"]
        text = "How excellent is your mercy, O God! The children of men shall take refuge under the shadow of your wings. For with you is the well of life, and in your light shall we see light."
        if language_style == "traditional":
            text = "How excellent is thy mercy, O God! The children of men shall put their trust under the shadow of thy wings. For with thee is the well of life, and in thy light shall we see light."
        if setting == "family-opening-sentence-fixed":
            return [
                Line("Opening Sentence", "heading"),
                Line(
                    text,
                    "leader",
                ),
                Line("Psalm 36:7, 9", "citation"),
            ]
        else:
            return EPOpeningSentence(self.office).get_lines()


class FamilyCloseOfDayOpeningSentence(Module):
    name = "Opening Sentence"

    def get_lines(self):
        setting = self.office.settings["family-opening-sentence"]
        language_style = self.office.settings["language_style"]
        text = "I will lay me down in peace, and take my rest; for you, LORD, only, make me dwell in safety."
        if language_style == "traditional":
            text = "I will lay me down in peace, and take my rest; for it is thou, Lord, only, that makest me dwell in safety"
        if setting == "family-opening-sentence-fixed":
            return [
                Line("Opening Sentence", "heading"),
                Line(
                    text,
                    "leader",
                ),
                Line("Psalm 4:8", "citation"),
            ]
        else:
            return EPOpeningSentence(self.office).get_lines()


class FamilyMorningPsalm(Module):
    name = "Psalm"

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        gloria_patri = "gloria_patri_traditional" if language_style == "traditional" else "gloria_patri"
        psalm_style = self.office.settings["psalm_style"]
        return (
            get_psalms(
                "51:10-12",
                api=True,
                verse_numbers=self.show_verse_numbers,
                language_style=language_style,
                headings=psalm_style,
                display_language=self.language,
            )
            + [Line("", "spacer")]
            + self._ftl(gloria_patri)
        )


class FamilyMiddayPsalm(Module):
    name = "Psalm"

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        gloria_patri = "gloria_patri_traditional" if language_style == "traditional" else "gloria_patri"
        psalm_style = self.office.settings["psalm_style"]
        return (
            get_psalms(
                "113:1-4",
                api=True,
                verse_numbers=self.show_verse_numbers,
                language_style=language_style,
                headings=psalm_style,
                display_language=self.language,
            )
            + [Line("", "spacer")]
            + self._ftl(gloria_patri)
        )


class FamilyCloseOfDayPsalm(Module):
    name = "Psalm"

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        gloria_patri = "gloria_patri_traditional" if language_style == "traditional" else "gloria_patri"
        psalm_style = self.office.settings["psalm_style"]
        return (
            get_psalms(
                "134",
                api=True,
                verse_numbers=self.show_verse_numbers,
                language_style=language_style,
                headings=psalm_style,
                display_language=self.language,
            )
            + [Line("", "spacer")]
            + self._ftl(gloria_patri)
        )


class FamilyReadingModule(ReadingModule):
    name = "Reading"

    def get_lines(self):
        setting = self.office.settings["family_readings"]
        audio_setting = self.office.settings["family_reading_audio"]
        if setting == "long":
            scripture = self.get_long()
            audio = self.audio(scripture["passage"], "NT")
            return [
                Line("A Reading from Holy Scripture", "heading"),
                Line(scripture["passage"], "subheading"),
                Line(audio, "html") if audio and audio_setting == "on" else Line("", "html"),
                Line(
                    GenericDailyOfficeSerializer.handle_html(
                        self.remove_headings_if_needed(scripture["text"]),
                        html=True,
                        no_generate=True,
                        id=f"{self.get_safe_name()}_ad0aad27-4e5d-5ce3-8947-2bef1e5a5586",
                    ),
                    "html",
                ),
                Line("A period of silence may follow.", "rubric"),
            ]
        scripture = self.get_scripture()
        language_style = self.office.settings["language_style"]
        passage = scripture["traditional"] if language_style == "traditional" else scripture["sentence"]
        audio = self.audio(scripture["citation"], "NT")
        return [
            Line("A Reading from Holy Scripture", "heading"),
            Line(scripture["citation"], "subheading"),
            Line(audio, "html") if audio and audio_setting == "on" else Line("", "html"),
            Line(
                GenericDailyOfficeSerializer.handle_html(
                    passage,
                    html=True,
                    no_generate=True,
                    id=f"{self.get_safe_name()}_ad0aad27-4e5d-5ce3-8947-2bef1e5a5586",
                ),
                "html",
            ),
            Line("A period of silence may follow.", "rubric"),
        ]


class FamilyMorningScripture(FamilyReadingModule):
    name = "Reading"

    def get_long(self):
        translation = self.bible_translation
        return {
            "passage": (
                self.office.office_readings.mp_reading_1_abbreviated
                if self.office.office_readings.mp_reading_1_abbreviated
                else self.office.office_readings.mp_reading_1
            ),
            "text": self.get_reading("mp_reading_1", True, translation, text_only=True),
            "testament": self.office.office_readings.mp_reading_1_testament,
        }

    def get_scripture(self):
        day_of_year = self.office.date.date.timetuple().tm_yday
        number = day_of_year % 3

        scriptures = [
            {
                "sentence": "Blessed be the God and Father of our Lord Jesus Christ! According to his great mercy, he has caused us to be born again to a living hope through the resurrection of Jesus Christ from the dead.",
                "traditional": "Blessed be the God and Father of our Lord Jesus Christ, which according to his abundant mercy hath begotten us again unto a lively hope by the resurrection of Jesus Christ from the dead.",
                "citation": "1 PETER 1:3",
            },
            {
                "sentence": "Give thanks to the Father, who has qualified you to share in the inheritance of the saints in light. He has delivered us from the domain of darkness and transferred us to the kingdom of his beloved Son, in whom we have redemption, the forgiveness of sins.",
                "traditional": "Give thanks unto the Father, who hath made us meet to be partakers of the inheritance of the saints in light: Who hath delivered us from the power of darkness, and hath translated us into the kingdom of his dear Son: In whom we have redemption through his blood, even the forgiveness of sins.",
                "citation": "COLOSSIANS 1:12-14",
            },
            {
                "sentence": "If then you have been raised with Christ, seek the things that are above, where Christ is, seated at the right hand of God. Set your minds on things that are above, not on things that are on earth. For you have died, and your life is hidden with Christ in God. When Christ who is your life appears, then you also will appear with him in glory.",
                "traditional": "If ye then be risen with Christ, seek those things which are above, where Christ sitteth on the right hand of God. Set your affection on things above, not on things on the earth. For ye are dead, and your life is hid with Christ in God. When Christ, who is our life, shall appear, then shall ye also appear with him in glory.",
                "citation": "COLOSSIANS 3:1-4",
            },
        ]

        return scriptures[number]


class FamilyMiddayScripture(FamilyReadingModule):
    name = "Reading"

    def get_long(self):
        translation = self.bible_translation
        return {
            "passage": self.office.office_readings.mp_reading_2,
            "text": self.get_reading("mp_reading_2", True, translation, text_only=True),
            "testament": self.office.office_readings.mp_reading_2_testament,
        }

    def get_scripture(self):
        day_of_year = self.office.date.date.timetuple().tm_yday
        number = day_of_year % 2

        scriptures = [
            {
                "sentence": "Abide in me, and I in you. As the branch cannot bear fruit by itself, unless it abides in the vine, neither can you, unless you abide in me. I am the vine; you are the branches. Whoever abides in me and I in him, he it is that bears much fruit, for apart from me you can do nothing.",
                "traditional": "Abide in me, and I in you. As the branch cannot bear fruit of itself, except it abide in the vine; no more can ye, except ye abide in me. I am the vine, ye are the branches: He that abideth in me, and I in him, the same bringeth forth much fruit: for without me ye can do nothing.",
                "citation": "JOHN 15:4-5",
            },
            {
                "sentence": "Do not be anxious about anything, but in everything by prayer and supplication with thanksgiving let your requests be made known to God. And the peace of God, which surpasses all understanding, will guard your hearts and your minds in Christ Jesus.",
                "traditional": "Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God. And the peace of God, which passeth all understanding, shall keep your hearts and minds through Christ Jesus.",
                "citation": "PHILIPPIANS 4:6-7",
            },
        ]

        return scriptures[number]


class FamilyEarlyEveningScripture(FamilyReadingModule):
    name = "Reading"

    def get_long(self):
        translation = self.bible_translation
        return {
            "passage": (
                self.office.office_readings.ep_reading_1_abbreviated
                if self.office.office_readings.ep_reading_1_abbreviated
                else self.office.office_readings.ep_reading_1
            ),
            "text": self.get_reading("ep_reading_1", True, translation, text_only=True),
            "testament": self.office.office_readings.ep_reading_1_testament,
        }

    def get_scripture(self):
        day_of_year = self.office.date.date.timetuple().tm_yday
        number = day_of_year % 3

        scriptures = [
            {
                "sentence": "For what we proclaim is not ourselves, but Jesus Christ as Lord, with ourselves as your servants for Jesus’ sake. For God, who said, “Let light shine out of darkness,” has shone in our hearts, to give the light of the knowledge of the glory of God in the face of Jesus Christ.",
                "traditional": "For we preach not ourselves, but Christ Jesus the Lord; and ourselves your servants for Jesus’ sake. For God, who commanded the light to shine out of darkness, hath shined in our hearts, to give the light of the knowledge of the glory of God in the face of Jesus Christ.",
                "citation": "2 CORINTHIANS 4:5-6",
            },
            {
                "sentence": "Jesus spoke to them, saying, “I am the light of the world. Whoever follows me will not walk in darkness, but will have the light of life.”",
                "traditional": "Then spake Jesus again unto them, saying, I am the light of the world: he that followeth me shall not walk in darkness, but shall have the light of life.",
                "citation": "JOHN 8:12",
            },
            {
                "sentence": "Jesus said, “Behold, I stand at the door and knock. If anyone hears my voice and opens the door, I will come in to him and eat with him, and he with me.”",
                "traditional": "Jesus said, Behold, I stand at the door, and knock: if any man hear my voice, and open the door, I will come in to him, and will sup with him, and he with me. ",
                "citation": "REVELATION 3:20",
            },
        ]

        return scriptures[number]


class FamilyCloseOfDayScripture(FamilyReadingModule):
    name = "Reading"

    def get_long(self):
        translation = self.bible_translation
        return {
            "passage": self.office.office_readings.ep_reading_2,
            "text": self.get_reading("ep_reading_2", True, translation, text_only=True),
            "testament": self.office.office_readings.ep_reading_2_testament,
        }

    def get_scripture(self):
        day_of_year = self.office.date.date.timetuple().tm_yday
        number = day_of_year % 2

        scriptures = [
            {
                "sentence": "You keep them in perfect peace whose minds are stayed on you, because they trust in you. Trust in the LORD for ever, for the LORD God is an everlasting rock.",
                "traditional": "Thou wilt keep him in perfect peace, whose mind is stayed on thee: because he trusteth in thee. Trust ye in the Lord for ever: for the Lord God is everlasting strength. ",
                "citation": "ISAIAH 26:3-4",
            },
            {
                "sentence": "Now may the God of peace himself sanctify you completely, and may your whole spirit and soul and body be kept blameless at the coming of our Lord Jesus Christ.",
                "traditional": "May the very God of peace sanctify you wholly; and I pray God your whole spirit and soul and body be preserved blameless unto the coming of our Lord Jesus Christ.",
                "citation": "1 THESSALONIANS 5:23",
            },
        ]

        return scriptures[number]


class FamilyIntercessions(Module):
    def get_lines(self):
        return [
            Line("Intercessions", "heading"),
            Line("Prayers may be offered for ourselves and others.", "rubric"),
        ]


class FamilyCloseOfDayIntercessions(Module):
    def get_lines(self):
        return [
            Line("Intercessions", "heading"),
            Line(
                "Prayers may be offered for ourselves and others. It is appropriate that prayers of thanksgiving for the blessings of the day, and penitence for our sins, be included.",
                "rubric",
            ),
        ]


class FamilyPraise(Module):
    def get_lines(self):
        return [
            Line("Praise", "heading"),
            Line("A hymn or canticle may be used.", "rubric"),
        ]


class FamilyCredo(Module):
    def get_lines(self):
        creed = self.office.settings["family-creed"]

        if creed == "family-creed-yes":
            language_style = self.office.settings["language_style"]
            file = "creed_traditional" if language_style == "traditional" else "creed"
            return [
                Line("The Apostles' Creed", "heading"),
            ] + self._ftl(file)
        return []


class FamilyPater(Module):
    def get_lines(self):
        style = self.office.settings["language_style"]
        pater_style = self.office.settings["language_style_for_our_father"]
        filename = "pater_contemporary"
        if style == "traditional" or pater_style == "traditional":
            filename = "pater_traditional"
        return [
            Line("The Lord's Prayer", "heading"),
        ] + self._ftl(filename)


class FamilyMorningCollect(Module):
    def get_lines(self):
        collect_type = self.office.settings["family_collect"]
        if collect_type == "day_of_week":
            lines = MPAdditionalCollects(self.office).get_weekly_collect()
        elif collect_type == "day_of_year":
            lines = MPCollectOfTheDay(self.office).get_lines()
            lines = [Line("The Collect", "heading")] + lines[1:4]
        else:
            text = "O Lord, our heavenly Father, almighty and everlasting God, you have brought us safely to the beginning of this day: Defend us by your mighty power, that we may not fall into sin nor run into any danger; and that, guided by your Spirit, we may do what is righteous in your sight; through Jesus Christ our Lord."
            language_style = self.office.settings["language_style"]
            if language_style == "traditional":
                text = "O Lord, our heavenly Father, Almighty and everlasting God, who hast safely brought us to the beginning of this day; Defend us in the same with thy mighty power; and grant that this day we fall into no sin, neither run into any kind of danger; but that all our doings, being ordered by thy governance, may be righteous in thy sight; through Jesus Christ our Lord."
            lines = [
                Line("The Collect", "heading"),
                Line("In the Morning", "subheading"),
                Line(
                    text,
                    "leader",
                ),
                Line("Amen.", "congregation"),
            ]
        return lines


class FamilyMiddayCollect(Module):
    def get_lines(self):
        collect_type = self.office.settings["family_collect"]
        if collect_type == "day_of_week":
            lines = [
                Line("The Collects", "heading"),
                Line("At Midday", "subheading"),
            ] + MiddayPrayers(self.office).get_collect_lines()
        elif collect_type == "day_of_year":
            lines = MPCollectOfTheDay(self.office).get_lines()
            lines = [Line("The Collect", "heading")] + lines[1:4]
        else:
            lines = [
                Line("The Collect", "heading"),
                Line("At Midday", "subheading"),
                Line(
                    "Blessed Savior, at this hour you hung upon the Cross, stretching out your loving arms: Grant that all the peoples of the earth may look to you and be saved; for your tender mercies’ sake.",
                    "leader",
                ),
                Line("Amen.", "congregation"),
            ]
        return lines


class FamilyEarlyEveningCollect(Module):
    def get_lines(self):
        collect_type = self.office.settings["family_collect"]
        if collect_type == "day_of_week":
            lines = EPAdditionalCollects(self.office).get_weekly_collect()
        elif collect_type == "day_of_year":
            lines = EPCollectOfTheDay(self.office).get_lines()
            lines = [Line("The Collect", "heading")] + lines[1:4]
        else:
            lines = [
                Line("The Collect", "heading"),
                Line("At Early Evening", "subheading"),
                Line(
                    "Lord Jesus, stay with us, for evening is at hand and the day is past; be our companion in the way, kindle our hearts, and awaken hope, that we may know you as you are revealed in Scripture and the breaking of bread. Grant this for the sake of your love.",
                    "leader",
                ),
                Line("Amen.", "congregation"),
            ]
        return lines


class FamilyCloseOfDayCollect(Module):
    def get_lines(self):
        collect_type = self.office.settings["family_collect"]
        if collect_type == "day_of_week":
            lines = EPAdditionalCollects(self.office).get_weekly_collect()
        elif collect_type == "day_of_year":
            lines = EPCollectOfTheDay(self.office).get_lines()
            lines = [Line("The Collect", "heading")] + lines[1:4]
        else:
            lines = [
                Line("The Collect", "heading"),
                Line("At the Close of Day", "subheading"),
                Line(
                    "Visit this place, O Lord, and drive far from it all snares of the enemy; let your holy angels dwell with us to preserve us in peace; and let your blessing be upon us always; through Jesus Christ our Lord.",
                    "leader",
                ),
                Line("Amen.", "congregation"),
            ]
        return lines


class FamilyMorningPrayer(Office):
    name = "Family Prayer in the Morning"

    def get_modules(self):
        return [
            FamilyRubricSection(self),
            FamilyMorningOpeningSentence(self),
            FamilyMorningPsalm(self),
            FamilyMorningScripture(self),
            FamilyPraise(self),
            FamilyCredo(self),
            FamilyIntercessions(self),
            FamilyPater(self),
            FamilyMorningCollect(self),
        ]


class FamilyMiddayPrayer(Office):
    name = "Family Prayer at Midday"

    def get_modules(self):
        return [
            FamilyRubricSection(self),
            FamilyMiddayOpeningSentence(self),
            FamilyMiddayPsalm(self),
            FamilyMiddayScripture(self),
            FamilyIntercessions(self),
            FamilyPater(self),
            FamilyMiddayCollect(self),
        ]


class FamilyEarlyEveningPrayer(Office):
    name = "Family Prayer in the Early Evening"

    def get_modules(self):
        return [
            FamilyRubricSection(self),
            FamilyEarlyEveningOpeningSentence(self),
            FamilyEarlyEveningHymn(self),
            FamilyEarlyEveningScripture(self),
            FamilyPraise(self),
            FamilyCredo(self),
            FamilyIntercessions(self),
            FamilyPater(self),
            FamilyEarlyEveningCollect(self),
        ]


class FamilyCloseOfDayPrayer(Office):
    name = "Family Prayer at the Close of Day"

    def get_modules(self):
        return [
            FamilyRubricSection(self),
            FamilyCloseOfDayOpeningSentence(self),
            FamilyCloseOfDayPsalm(self),
            FamilyCloseOfDayScripture(self),
            FamilyPraise(self),
            FamilyCredo(self),
            FamilyCloseOfDayIntercessions(self),
            FamilyPater(self),
            FamilyCloseOfDayCollect(self),
            FamilyCloseOfDayHymn(self),
            FamilyCloseOfDayClosingSentence(self),
        ]


class EveningPrayer(Office):
    name = "Evening Prayer"

    def get_modules(self):
        litany = EPGreatLitany(self)
        modules = [
            EPOpeningSentence(self),
            Confession(self),
            Preces(self),
            EPInvitatory(self),
            EPPsalms(self),
            EPFirstReading(self),
            EPFirstCanticle(self),
            EPSecondReading(self),
            EPSecondCanticle(self),
            EPThirdReading(self),
            Creed(self),
            Prayers(self),
            EPCollectOfTheDay(self),
            EPAdditionalCollects(self, include_mission=not litany.show_great_litany),
            litany,
        ]
        # When used here, the Litany concludes the Office (BCP 2019, pp. 24/50).
        if litany.show_great_litany:
            return modules
        return modules + [
            Intercessions(self),
            FinalPrayers(self),
            Dismissal(self),
        ]


class MiddayInvitatory(Module):
    name = "Invitatory"

    @property
    def alleluia(self):
        alleluia = (
            self.office.date.evening_season.name != "Lent" and self.office.date.evening_season.name != "Holy Week"
        )
        return "Alleluia." if alleluia else ""

    def add_alleluia(self, line):
        line["content"] = line["content"].replace("{{ alleluia }}", self.alleluia)
        return line

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        file_name = "midday_invitatory_traditional" if language_style == "traditional" else "midday_invitatory"
        lines = self._ftl(file_name)
        return [self.add_alleluia((line)) for line in lines]


class MiddayPsalms(Module):
    name = "Psalms"

    def get_lines(self):
        psalms = "119:105-112,121,124,126"
        language_style = self.office.settings["language_style"]
        file_name = "gloria_patri_traditional" if language_style == "traditional" else "gloria_patri"
        psalm_style = self.office.settings["psalm_style"]
        lines = self._ftl(file_name)
        psalms = get_psalms(
            psalms,
            api=True,
            verse_numbers=self.show_verse_numbers,
            language_style=language_style,
            headings=psalm_style,
            display_language=self.language,
        )

        return [Line("The Psalms", "heading")] + psalms + lines


class MiddayScripture(Module):
    name = "Scripture"

    def get_scripture(self):
        if self.office.date.date.weekday() in [0, 3, 6]:
            return {
                "sentence": "Jesus said, “Now is the judgment of this world; now will the ruler of this world be cast out. And I, when I am lifted up from the earth, will draw all people to myself.”",
                "traditional": "Jesus said, “Now is the judgment of this world: now shall the prince of this world be cast out. And I, if I be lifted up from the earth, will draw all men unto me.”",
                "citation": "JOHN 12:31-32",
            }

        if self.office.date.date.weekday() in [1, 4]:
            return {
                "sentence": "If anyone is in Christ, he is a new creation. The old has passed away; behold, the new has come. All this is from God, who through Christ reconciled us to himself and gave us the ministry of reconciliation.",
                "traditional": "If any man be in Christ, he is a new creature: old things are passed away; behold, all things are become new. And all things are of God, who hath reconciled us to himself by Jesus Christ, and hath given to us the ministry of reconciliation.",
                "citation": "2 CORINTHIANS 5:17-18",
            }

        if self.office.date.date.weekday() in [2, 5]:
            return {
                "sentence": "From the rising of the sun to its setting my name will be great among the nations, and in every place incense will be offered to my name, and a pure offering. For my name will be great among the nations, says the Lord of Hosts.",
                "traditional": "From the rising of the sun even unto the going down of the same my name shall be great among the Gentiles; and in every place incense shall be offered unto my name, and a pure offering: for my name shall be great among the heathen, saith the Lord of hosts.",
                "citation": "MALACHI 1:11",
            }

    def get_lines(self):
        scripture = self.get_scripture()
        language_style = self.office.settings["language_style"]
        field = "traditional" if language_style == "traditional" else "sentence"
        return [
            Line("The Reading", "heading"),
            Line(scripture[field], "leader"),
            Line(scripture["citation"], "citation"),
            Line("The Word of the Lord", "leader_dialogue"),
            Line("Thanks be to God.", "congregation_dialogue"),
            Line("A meditation, silent or spoken, may follow.", "rubric"),
        ]


class MiddayPrayers(Module):
    name = "Prayers"

    collects = [
        (
            (
                "Blessed Savior, at this hour you hung upon the Cross, stretching out your loving arms: Grant that all the peoples of the earth may look to you and be saved; for your tender mercies’ sake.",
                "Blessed Savior, who at this hour didst hang upon the cross stretching out thy loving arms: Grant that all the peoples of the earth may look unto thee and be saved; for thy tender mercies’ sake.",
            )
        ),
        (
            (
                "Almighty Savior, who at mid-day called your servant Saint Paul to be an apostle to the Gentiles: We pray you to illumine the world with the radiance of your glory, that all nations may come and worship you; for you live and reign with the Father and the Holy Spirit, one God, for ever and ever.",
                "Almighty Savior, who at mid-day didst call thy servant Saint Paul to be an apostle to the Gentiles: We pray thee to illumine the world with the radiance of thy glory, that all nations may come and worship thee; for thou livest and reignest with the Father and the Holy Spirit, one God, world without end. ",
            )
        ),
        (
            (
                "Father of all mercies, you revealed your boundless compassion to your apostle Saint Peter in a three-fold vision: Forgive our unbelief, we pray, and so strengthen our hearts and enkindle our zeal, that we may fervently desire the salvation of all people, and diligently labor in the extension of your kingdom; through him who gave himself for the life of the world, your Son our Savior Jesus Christ.",
                "Father of all mercies, thou hast revealed thy boundless compassion to thine apostle Saint Peter in a three-fold vision: Forgive our unbelief, we pray, and so strengthen our hearts and enkindle our zeal, that we may fervently desire the salvation of all people, and diligently labor in the extension of thy kingdom; through him who gave himself for the life of the world, thy Son our Savior Jesus Christ. ",
            )
        ),
        (
            (
                "Pour your grace into our hearts, O Lord, that we who have known the incarnation of your Son Jesus Christ, announced by an angel to the Virgin Mary, may by his Cross and passion be brought to the glory of his resurrection; who lives and reigns with you, in the unity of the Holy Spirit, one God, now and for ever.",
                "We beseech thee, O Lord, pour thy grace into our hearts; that as we have known the incarnation of thy Son Jesus Christ announced by the message of an angel to the Virgin Mary, so by his cross and passion we may be brought unto the glory of his resurrection; through the same Christ our Lord.",
            )
        ),
    ]

    def get_collects(self):
        day_of_year = self.office.date.date.timetuple().tm_yday
        collect_number = day_of_year % 3 + 1

        if self.office.date.primary.name in ["Conversion of Paul the Apostle"]:
            return self.collects[0], self.collects[1]

        if self.office.date.primary.name in ["Peter and Paul, Apostles"]:
            return self.collects[0], self.collects[1], self.collects[2]

        if self.office.date.primary.name in ["Confession of Peter the Apostle"]:
            return self.collects[0], self.collects[2]

        if self.office.date.primary.name in [
            "The Annunciation of our Lord Jesus Christ to the Virgin Mary",
            "The Virgin Mary, Mother of our Lord Jesus Christ",
            "The Visitation of the Virgin Mary to Elizabeth and Zechariah",
            "The Presentation of Our Lord Jesus Christ in the Temple",
        ]:
            return self.collects[0], self.collects[3]

        return self.collects[0], self.collects[collect_number]

    def get_collect_lines(self):
        language_style = self.office.settings["language_style"]
        collects = self.get_collects()
        lines = []
        for collect in collects:
            text = collect[1] if language_style == "traditional" else collect[0]
            lines.append(Line("", "spacer"))
            lines.append(Line(text, "leader"))
            lines.append(Line("Amen.", "congregation"))
        return lines

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        pater_style = self.office.settings["language_style_for_our_father"]
        kyrie_file = (
            "kyrie_traditional"
            if language_style == "traditional" or pater_style == "traditional"
            else "kyrie_contemporary"
        )
        pater_file = (
            "pater_traditional"
            if language_style == "traditional" or pater_style == "traditional"
            else "pater_contemporary"
        )
        kyrie = self._ftl(kyrie_file)
        pater = self._ftl(pater_file)
        suffrages_1_file_name = (
            "midday_suffrages_1_traditional" if language_style == "traditional" else "midday_suffrages_1"
        )
        suffrages_2_file_name = (
            "midday_suffrages_2_traditional" if language_style == "traditional" else "midday_suffrages_2"
        )
        suffrages_1 = self._ftl(suffrages_1_file_name)
        suffrages_2 = self._ftl(suffrages_2_file_name)
        return (
            [
                Line("The Prayers", "heading"),
            ]
            + suffrages_1
            + [
                Line("", "spacer"),
            ]
            + kyrie
            + [Line("Officiant and People", "rubric")]
            + pater
            + [
                Line("", "spacer"),
            ]
            + suffrages_2
            + self.get_collect_lines()
        )


class MiddayAdditonalCollects(AdditionalCollects):
    def get_lines(self):
        extra_collects = self.get_extra_collects()
        collects = tuple([list(extra_collect.values()) for extra_collect in extra_collects])
        lines = []
        style = self.office.settings["language_style"]
        for collect in collects:
            leader_part = collect[2] if style == "traditional" else collect[1]
            lines.append(Line("", "spacer"))
            lines.append(Line(collect[0], "subheading"))
            lines.append(Line(leader_part, "leader"))
            lines.append(Line("Amen.", "congregation"))
        return lines


class MiddayConclusion(Module):
    name = "Conclusion"

    @property
    def alleluia(self):
        alleluia = self.office.date.season.name == "Eastertide"
        return "Alleluia. Alleluia." if alleluia else ""

    def add_alleluia(self, line):
        line["content"] = line["content"].replace("{{ alleluia }}", self.alleluia)
        return line

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        file_name = "midday_conclusion_traditional" if language_style == "traditional" else "midday_conclusion"
        lines = self._ftl(file_name)
        return [self.add_alleluia((line)) for line in lines]


class MiddayPrayer(Office):
    name = "Midday Prayer"

    def get_modules(self):
        return [
            MiddayInvitatory(self),
            MiddayPsalms(self),
            MiddayScripture(self),
            MiddayPrayers(self),
            MiddayAdditonalCollects(self),
            MiddayConclusion(self),
        ]


class ComplineOpeningSentence(Module):
    name = "Opening Sentence"

    # heading
    # subheading
    # citation
    # html
    # leader
    # congregation
    # rubric
    # leader_dialogue
    # congregation_dialogue

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        final_line = (
            "Who hath made heaven and earth." if language_style == "traditional" else "The maker of heaven and earth."
        )
        return [
            Line("Opening Sentence", "heading"),
            Line("The Officiant begins:", "rubric"),
            Line("The Lord Almighty grant us a peaceful night and a perfect end.", "leader_dialogue"),
            Line("Amen.", "congregation_dialogue"),
            Line("Our help is in the Name of the Lord;", "leader_dialogue"),
            Line(final_line, "congregation_dialogue"),
        ]


class ComplineConfession(Module):
    name = "Confession"

    # heading
    # subheading
    # citation
    # html
    # leader
    # congregation
    # rubric
    # leader_dialogue
    # congregation_dialogue

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        file_name = "confession_compline_traditional" if language_style == "traditional" else "confession_compline"
        return (
            [
                Line("Confession of Sin", "heading"),
                Line("The Officiant continues", "rubric"),
                Line("Let us humbly confess our sins unto Almighty God.", "leader_dialogue"),
                Line("Silence may be kept. The Officiant and People then say", "rubric", silence_after=6),
            ]
            + self._ftl(file_name)
            + [
                Line("The Officiant alone says", "rubric"),
                Line(
                    "May almighty God grant us forgiveness of all our sins, and the grace and comfort of the Holy Spirit. ",
                    "leader",
                ),
                Line("Amen.", "congregation"),
            ]
        )


class ComplineInvitatory(Module):
    name = "Invitatory"

    # heading
    # subheading
    # citation
    # html
    # leader
    # congregation
    # rubric
    # leader_dialogue
    # congregation_dialogue

    @property
    def alleluia(self):
        alleluia = self.office.date.evening_season.name not in ["Lent", "Holy Week"]
        return " Alleluia." if alleluia else ""

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        ghost = "Ghost" if language_style == "traditional" else "Spirit"
        return [
            Line("Invitatory", "heading"),
            Line("O God, make speed to save us;", "leader_dialogue"),
            Line("O Lord, make haste to help us.", "congregation_dialogue"),
            Line(f"Glory be to the Father, and to the Son, and to the Holy {ghost};", "leader_dialogue"),
            Line(
                "As it was in the beginning, is now, and ever shall be, world without end. Amen.{}".format(
                    self.alleluia
                ),
                "congregation_dialogue",
            ),
        ]


class ComplinePsalms(Module):
    name = "Psalms"

    def gloria_patri(self):
        language_style = self.office.settings["language_style"]
        file = "gloria_patri_traditional" if language_style == "traditional" else "gloria_patri"
        return [Line("", "spacer")] + self._ftl(file)

    def get_lines(self):
        psalms = "4,31:1-6,91,134"
        language_style = self.office.settings["language_style"]
        psalm_style = self.office.settings["psalm_style"]
        psalms = get_psalms(
            psalms,
            api=True,
            verse_numbers=self.show_verse_numbers,
            language_style=language_style,
            headings=psalm_style,
            display_language=self.language,
        )

        return [Line("The Psalms", "heading")] + psalms + self.gloria_patri()


class ComplineScripture(Module):
    name = "Scripture"

    def get_scripture(self):
        if self.office.date.date.weekday() in [0, 4]:
            return {
                "sentence": "You, O Lord, are in the midst of us, and we are called by your name; do not leave us.",
                "traditional": "Thou, O Lord, art in the midst of us, and we are called by thy Name. Leave us not, O Lord our God.",
                "citation": "JEREMIAH 14:9",
            }

        if self.office.date.date.weekday() in [1, 5]:
            return {
                "sentence": "Come to me, all who labor and are heavy laden, and I will give you rest. Take my yoke upon you, and learn from me, for I am gentle and lowly in heart, and you will find rest for your souls. For my yoke is easy, and my burden is light.",
                "traditional": "Come unto me, all ye that labor and are heavy laden, and I will give you rest. Take my yoke upon you, and learn of me; for I am meek and lowly in heart; and ye shall find rest unto your souls. For my yoke is easy, and my burden is light. ",
                "citation": "MATTHEW 11:28-30",
            }

        if self.office.date.date.weekday() in [2, 6]:
            return {
                "sentence": "Now may the God of peace who brought again from the dead our Lord Jesus, the great shepherd of the sheep, by the blood of the eternal covenant, equip you with everything good that you may do his will, working in us that which is pleasing in his sight, through Jesus Christ, to whom be glory forever and ever. Amen.",
                "traditional": "Now the God of peace, that brought again from the dead our Lord Jesus, that great Shepherd of the sheep, through the blood of the everlasting covenant, make you perfect in every good work to do his will, working in you that which is well pleasing in his sight; through Jesus Christ, to whom be glory for ever and ever. Amen.",
                "citation": "HEBREWS 13:20-21",
            }

        if self.office.date.date.weekday() in [3]:
            return {
                "sentence": "Be sober-minded; be watchful. Your adversary the devil prowls around like a roaring lion, seeking someone to devour. Resist him, firm in your faith.",
                "traditional": "Be sober, be vigilant, because your adversary the devil, as a roaring lion, walketh about, seeking whom he may devour: whom resist, steadfast in the faith.",
                "citation": "1 PETER 5:8-9",
            }

    def get_lines(self):
        scripture = self.get_scripture()
        return [
            Line("The Reading", "heading"),
            Line(scripture["sentence"], "leader"),
            Line(scripture["citation"], "citation"),
            Line("The Word of the Lord", "leader_dialogue"),
            Line("Thanks be to God.", "congregation_dialogue"),
        ]


class ComplinePrayers(AdditionalCollects):
    name = "Prayers"

    collects = [
        (
            "A Collect for Evening",
            "Visit this place, O Lord, and drive far from it all snares of the enemy; let your holy angels dwell with us to preserve us in peace; and let your blessing be upon us always; through Jesus Christ our Lord.",
            "Visit this place, we beseech thee, O Lord, and drive from it all the snares of the enemy; let thy holy angels dwell herein to preserve us in peace; and may thy blessing be upon us evermore; through Jesus Christ our Lord.",
        ),
        (
            "A Collect for Aid Against Peril",
            "Lighten our darkness, we beseech you, O Lord; and by your great mercy defend us from all perils and dangers of this night; for the love of your only Son, our Savior Jesus Christ.",
            "Lighten our darkness, we beseech thee, O Lord; and by thy great mercy defend us from all perils and dangers of this night; for the love of thine only Son, our Savior Jesus Christ.",
        ),
        (
            "A Collect for Evening",
            "Be present, O merciful God, and protect us through the hours of this night, so that we who are wearied by the changes and chances of this life may rest in your eternal changelessness; through Jesus Christ our Lord.",
            "Be present, O merciful God, and protect us through the hours of this night, so that we who are wearied by the changes and chances of this life may rest in thine eternal changelessness; through Jesus Christ our Lord.",
        ),
        (
            "A Collect for Evening",
            "Look down, O Lord, from your heavenly throne, illumine this night with your celestial brightness, and from the children of light banish the deeds of darkness; through Jesus Christ our Lord.",
            "Look down, O Lord, from thy heavenly throne, illumine the darkness of this night with thy celestial brightness, and from the children of light banish the deeds of darkness; through Jesus Christ our Lord.",
        ),
        (
            "A Collect for Saturdays",
            "We give you thanks, O God, for revealing your Son Jesus Christ to us by the light of his resurrection: Grant that as we sing your glory at the close of this day, our joy may abound in the morning as we celebrate the Paschal mystery; through Jesus Christ our Lord.",
            "We give thee thanks, O God, for revealing thy Son Jesus Christ to us by the light of his resurrection: Grant that as we sing thy glory at the close of this day, our joy may abound in the morning as we celebrate the Paschal mystery; through Jesus Christ our Lord.",
        ),
        (
            "A Collect for Mission",
            "Keep watch, dear Lord, with those who work, or watch, or weep this night, and give your angels charge over those who sleep. Tend the sick, Lord Christ; give rest to the weary, bless the dying, soothe the suffering, pity the afflicted, shield the joyous; and all for your love’s sake.",
            "Keep watch, dear Lord, with those who work, or watch, or weep this night, and give thine angels charge over those who sleep. Tend the sick, Lord Christ; give rest to the weary, bless the dying, soothe the suffering, pity the afflicted, shield the joyous; and all for thy love’s sake.",
        ),
        (
            "A Collect for Evening",
            "O God, your unfailing providence sustains the world we live in and the life we live: Watch over those, both night and day, who work while others sleep, and grant that we may never forget that our common life depends upon each other’s toil; through Jesus Christ our Lord.",
            "O God, whose unfailing providence sustaineth the world we live in and the life we live: Watch over those, both night and day, who work while others sleep, and grant that we may never forget that our common life depends upon each other’s toil; through Jesus Christ our Lord.",
        ),
    ]

    def get_collects(self):
        if self.office.date.date.weekday() in [6]:  # Sunday
            return self.collects[0], self.collects[1], self.collects[5]

        if self.office.date.date.weekday() in [0]:  # Monday
            return self.collects[2], self.collects[3], self.collects[5]

        if self.office.date.date.weekday() in [1]:  # Tuesday
            return self.collects[0], self.collects[2], self.collects[5]

        if self.office.date.date.weekday() in [2]:  # Wednesday
            return self.collects[1], self.collects[3], self.collects[6]

        if self.office.date.date.weekday() in [3]:  # Thursday
            return self.collects[0], self.collects[3], self.collects[5]

        if self.office.date.date.weekday() in [4]:  # Friday
            return self.collects[1], self.collects[2], self.collects[6]

        if self.office.date.date.weekday() in [5]:  # Saturday
            return self.collects[2], self.collects[4], self.collects[5]

    def get_collect_lines(self):
        extra_collects = self.get_extra_collects()
        extra_collects = tuple([list(extra_collect.values()) for extra_collect in extra_collects])
        collects = self.get_collects() + extra_collects
        lines = []
        style = self.office.settings["language_style"]
        for collect in collects:
            leader_part = collect[2] if style == "traditional" else collect[1]
            lines.append(Line("", "spacer"))
            lines.append(Line(collect[0], "subheading"))
            lines.append(Line(leader_part, "leader"))
            lines.append(Line("Amen.", "congregation"))
        return lines

    def get_lines(self):
        style = self.office.settings["language_style"]
        our_father_style = self.office.settings["language_style_for_our_father"]
        if style == "traditional" or our_father_style == "traditional":
            kyrie_file = "kyrie_traditional"
            pater_file = "pater_traditional"
        else:
            kyrie_file = "kyrie_contemporary"
            pater_file = "pater_contemporary"
        kyrie = self._ftl(kyrie_file)
        pater = self._ftl(pater_file)
        dialogue = [
            Line("The Prayers", "heading"),
            Line("Into your hands, O Lord, I commend my spirit;", "leader_dialogue"),
            Line("For you have redeemed me, O Lord, O God of truth.", "congregation_dialogue"),
            Line("Keep me, O Lord, as the apple of your eye;", "leader_dialogue"),
            Line("Hide me under the shadow of your wings.", "congregation_dialogue"),
            Line("", "spacer"),
        ]
        traditional_dialogue = [
            Line("The Prayers", "heading"),
            Line("Into thy hands, O Lord, I commend my spirit;", "leader_dialogue"),
            Line("For thou hast redeemed me, O Lord, thou God of truth.", "congregation_dialogue"),
            Line("Keep me, O Lord, as the apple of thine eye;", "leader_dialogue"),
            Line("Hide me under the shadow of thy wings.", "congregation_dialogue"),
            Line("", "spacer"),
        ]

        dialogue_2 = [
            Line("", "spacer"),
            Line("O Lord, hear our prayer", "leader_dialogue"),
            Line("And let our cry come to you.", "congregation_dialogue"),
            Line("Let us pray.", "leader_dialogue"),
        ]
        traditional_dialogue_2 = [
            Line("", "spacer"),
            Line("O Lord, hear our prayer;", "leader_dialogue"),
            Line("And let our cry come unto thee.", "congregation_dialogue"),
            Line("Let us pray.", "leader_dialogue"),
        ]
        return (
            (traditional_dialogue if style == "traditional" else dialogue)
            + kyrie
            + [Line("Officiant and People", "rubric")]
            + pater
            + (traditional_dialogue_2 if style == "traditional" else dialogue_2)
            + self.get_collect_lines()
        )


class ComplineCanticle(Module):
    name = "Nunc Dimittis"

    @property
    def antiphon(self):
        return "Guide us waking, O Lord, and guard us sleeping; that awake we may watch with Christ, and asleep we may rest in peace.{}".format(
            self.alleluia
        )

    @property
    def alleluia(self):
        alleluia = self.office.date.evening_season.name == "Eastertide"
        return " Alleluia, alleluia, alleluia." if alleluia else ""

    def get_lines(self):
        language_style = self.office.settings["language_style"]
        filename = "ep2_traditional" if language_style == "traditional" else "ep2"
        canticle = self._ftl(filename)
        gloria_patri_filename = "gloria_patri_traditional" if language_style == "traditional" else "gloria_patri"
        return (
            [
                Line("Nunc Dimittis", "heading"),
                Line("The Song of Simeon", "subheading"),
                Line(
                    "The Officiant and People say or sing the Song of Simeon with this Antiphon, all standing",
                    "rubric",
                ),
                Line(self.antiphon, "congregation"),
                Line("", "spacer"),
            ]
            + canticle
            + self._ftl(gloria_patri_filename)
            + [Line("", "spacer"), Line(self.antiphon, "congregation")]
        )
        return self._ftl(filename)


class ComplineConclusion(Module):
    name = "Conclusion"

    def get_lines(self):
        return [
            Line("The Dismissal", "heading"),
            Line("Let us bless the Lord.", "leader_dialogue"),
            Line("Thanks be to God.", "congregation_dialogue"),
            Line("The Officiant concludes with the following", "rubric"),
            Line(
                "The almighty and merciful Lord, Father, Son, and Holy Spirit, bless us and keep us, this night and evermore.",
                "leader_dialogue",
            ),
            Line("Amen.", "congregation_dialogue"),
        ]


class Compline(Office):
    name = "Compline"

    def get_modules(self):
        return [
            ComplineOpeningSentence(self),
            ComplineConfession(self),
            ComplineInvitatory(self),
            ComplinePsalms(self),
            ComplineScripture(self),
            ComplinePrayers(self),
            ComplineCanticle(self),
            ComplineConclusion(self),
        ]


class Readings(Module):
    def __init__(self, request, year, month, day, translation="esv", psalms="contemporary", style="whole_verse"):
        self.settings = Settings(request)

        self.date = get_calendar_date("{}-{}-{}".format(year, month, day))
        self.mass_year = get_church_year("{}-{}-{}".format(year, month, day)).mass_year
        self.translation = translation
        self.psalms = psalms
        self.style = style

        try:
            self.holy_day_readings = HolyDayOfficeDay.objects.get(commemoration=self.date.primary)
        except (HolyDayOfficeDay.DoesNotExist, ValueError):
            self.holy_day_readings = None

        self.standard_readings = StandardOfficeDay.objects.get(month=self.date.date.month, day=self.date.date.day)

        self.thirty_day_psalter_day = ThirtyDayPsalterDay.objects.get(day=self.date.date.day)


class OfficeAPIView(APIView):
    permission_classes = [ReadOnly]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        # Only the in-process management command can set this attribute;
        # query parameters and HTTP headers cannot bypass the web date window.
        if not request.GET.get("include_audio_links") or getattr(request, "_audio_prewarm", False) is True:
            return
        try:
            requested_date = datetime.date(kwargs["year"], kwargs["month"], kwargs["day"])
        except (KeyError, TypeError, ValueError):
            raise ValidationError("Invalid office date.")
        today = timezone.localdate()
        if not today - datetime.timedelta(days=3) <= requested_date <= today + datetime.timedelta(days=9):
            raise PermissionDenied(
                "Audio is available from three days ago through nine days ahead.", code="audio_date_unavailable"
            )

    def get(self, request, year, month, day):
        raise NotImplementedError("You must implement this method.")

    def office_response(self, request, office_class, year, month, day):
        """Serve an office (text or audio metadata) for a GET request.

        Successful JSON responses are kept for OFFICE_API_CACHE_SECONDS (see
        office/response_cache.py). Audio requests never synthesize speech or run
        ffmpeg here: when anything is missing, one background build is queued
        and the client gets 202 with a Retry-After (see office/audio_builds.py).
        The update_audio_files cron (``_audio_prewarm``) and the background
        build itself (``_audio_build``) generate inline; neither attribute can
        be set from HTTP input.
        """
        include_audio = bool(request.GET.get("include_audio_links"))
        prewarm = getattr(request, "_audio_prewarm", False) is True
        background = getattr(request, "_audio_build", False) is True
        cache_key = None
        if not prewarm and request.accepted_renderer.format == "json":
            cache_key = response_cache.key_for(request, "json")
        if cache_key and not background:
            cached = response_cache.fetch(cache_key)
            if cached is not None:
                return cached

        identity = request.get_full_path()
        deferred = include_audio and not (prewarm or background)
        if deferred:
            if audio_builds.has_failed(identity):
                raise AudioBuildFailed()
            if audio_builds.is_building(identity):
                return self.audio_preparing_response()

        office = office_class(request, year, month, day)
        if not include_audio:
            data = OfficeSerializer(office).data
        elif not deferred:
            data = OfficeAudioSerializer(office).data
        else:
            try:
                with audio_builds.deferred_generation():
                    data = OfficeAudioSerializer(office).data
            except AudioNotReady:
                path, query = request.path_info, request.META.get("QUERY_STRING", "")
                audio_builds.schedule(identity, lambda: build_office_audio(path, query))
                return self.audio_preparing_response()

        if include_audio and not has_audio_track(data):
            # An audio answer without a track is a passing failure (clips not on
            # disk yet, an encode that failed). Don't hand it to everyone with
            # these settings, here or at Cloudflare; the client asks again.
            return Response(data, headers={"Cache-Control": "no-store"})
        if not cache_key:
            return Response(data)
        renderer = request.accepted_renderer
        content = renderer.render(data, request.accepted_media_type, self.get_renderer_context())
        response_cache.store(cache_key, content)
        return HttpResponse(content, content_type=renderer.media_type)

    @staticmethod
    def audio_preparing_response():
        retry_after = settings.AUDIO_BUILD_RETRY_AFTER
        return Response(
            {
                "audio": {
                    "status": "preparing",
                    "retry_after": retry_after,
                    "tracks": [],
                    "headings": [],
                    "single_track": [],
                }
            },
            status=202,
            headers={"Retry-After": str(retry_after), "Cache-Control": "no-store"},
        )


def has_audio_track(data):
    """True when serialized office data carries a combined audio track."""
    audio = data.get("audio") if hasattr(data, "get") else None
    return isinstance(audio, dict) and bool(audio.get("single_track"))


def build_office_audio(path, query_string):
    """Background job: render this office URL with audio generation allowed.

    Runs the real view (so the same settings, date window, and serializer
    apply) and, on success, leaves the response in the short-lived cache for
    the polling client. Returns True when the office rendered with HTTP 200.
    """
    request = RequestFactory().get(path, QUERY_STRING=query_string)
    request._audio_build = True
    match = resolve(path)
    response = match.func(request, *match.args, **match.kwargs)
    if response.status_code != 200:
        logger.warning("Background office audio build returned HTTP %s", response.status_code)
    return response.status_code == 200


def spoken_psalm_sections(modules):
    """The modules as the office audio says them.

    Psalm 119's section letters are said at the end of the verse before each
    section, as when they were part of its text, and their printed headings
    are silent and keep the psalm in one request; so the psalm's recorded
    clips keep their cache keys (see psalter.utils._audio_suffix).
    """
    return [
        {
            **module,
            "lines": [
                {**line, "content": line["content"] + line["audio_suffix"]} if line.get("audio_suffix") else line
                for line in module["lines"]
                if not line.get("psalm_section")
            ],
        }
        for module in modules
    ]


class GenericDailyOfficeSerializer(serializers.Serializer):
    modules = serializers.SerializerMethodField()

    def get_modules(self, obj):
        modules = [module.json for module in obj.get_modules()]
        modules = [module for module in modules if module and module["lines"]]
        if TTS_PROVIDER.name in {"elevenlabs", "gemini"}:
            # Midday and Compline have short, plain-text Scripture modules.
            for module in modules:
                if module["name"] == "Scripture":
                    reading_lines = [
                        line
                        for line in module["lines"]
                        if line["line_type"] in {"leader", "leader_dialogue", "reader"}
                    ]
                    voice = self.reading_voice(" ".join(line["content"] for line in reading_lines))
                    for line in reading_lines:
                        line["audio_voice"] = voice
        return modules

    # Anglican pointing / breath marks used in the psalter and canticles. They
    # are visual reading cues (e.g. the mid-verse asterisk) and must never be
    # spoken, or the voice literally says "asterisk".
    _TTS_POINTING_RE = re.compile(r"[ \t]*[*\u2020\u2021\u2051][ \t]*")

    @staticmethod
    def normalize_tts_text(content):
        """Prepare text for synthesis: apply admin-editable pronunciation
        overrides and strip liturgical pointing marks. Affects TTS input (and
        the clip hash) only, never the text shown to the user."""
        from office.models import PronunciationOverride
        from office.audio_text import expand_spoken_numbers

        try:
            content = PronunciationOverride.apply(content, provider=TTS_PROVIDER.name)
        except Exception:
            # Never let a bad override break audio; fall back to the raw text.
            pass
        # Replace pointing marks (and any spaces hugging them) with a single
        # space so the surrounding words don't run together.
        content = GenericDailyOfficeSerializer._TTS_POINTING_RE.sub(" ", content)
        return expand_spoken_numbers(content)

    @staticmethod
    def record_audio_clip(
        key,
        filename,
        text,
        line_type,
        voice,
        kind,
        file_path,
        word_timing=None,
    ):
        """Ensure an AudioClip row exists for a generated file (backfill-friendly)."""
        try:
            from office.models import AudioClip

            try:
                duration = MP3(file_path).info.length
            except Exception:
                duration = None
            clip, created = AudioClip.objects.get_or_create(
                key=key,
                defaults={
                    "filename": filename,
                    "text": text,
                    "line_type": line_type,
                    "provider": TTS_PROVIDER.name,
                    "voice": voice,
                    "model": TTS_PROVIDER.model,
                    "speed": TTS_PROVIDER.speed,
                    "kind": kind,
                    "duration": duration,
                    "word_timing": word_timing or [],
                },
            )
            if not created:
                update_fields = []
                if not clip.provider:
                    clip.provider = TTS_PROVIDER.name
                    update_fields.append("provider")
                if word_timing and not clip.word_timing:
                    clip.word_timing = word_timing
                    clip.duration = duration
                    update_fields.extend(("word_timing", "duration"))
                if update_fields:
                    clip.save(update_fields=(*update_fields, "updated"))
        except Exception:
            # DB tracking is best-effort; audio generation must not depend on it.
            pass

    @staticmethod
    def word_timing_sidecar(file_path):
        return f"{file_path}.json"

    @staticmethod
    def save_word_timing(file_path, word_timing):
        """Persist alignment beside audio so it survives DB row maintenance."""
        if not word_timing:
            return
        sidecar = GenericDailyOfficeSerializer.word_timing_sidecar(file_path)
        temp_sidecar = f"{sidecar}.part"
        try:
            with open(temp_sidecar, "w", encoding="utf-8") as handle:
                json.dump(word_timing, handle, separators=(",", ":"))
            os.replace(temp_sidecar, sidecar)
        except Exception:
            if os.path.exists(temp_sidecar):
                os.remove(temp_sidecar)

    @staticmethod
    def get_clip_word_timing(path, text=None):
        """Load clip-relative word timing from the DB, then its sidecar."""
        if not path or AUDIO_CLIP_COLLECTOR.get() is not None:
            return []

        def fill_gaps(timing):
            if text is not None and TTS_PROVIDER.name == "gemini":
                from office.gemini_alignment import interpolate_short_gaps

                return interpolate_short_gaps(GenericDailyOfficeSerializer.normalize_tts_text(text), timing)
            return timing

        filename = path.removeprefix(settings.MEDIA_URL).lstrip("/")
        try:
            from office.models import AudioClip

            timing = AudioClip.objects.filter(filename=filename).values_list("word_timing", flat=True).first()
            if timing:
                return fill_gaps(timing)
        except Exception:
            pass
        sidecar = GenericDailyOfficeSerializer.word_timing_sidecar(os.path.join(settings.MEDIA_ROOT, filename))
        try:
            with open(sidecar, encoding="utf-8") as handle:
                return fill_gaps(json.load(handle))
        except (OSError, ValueError, TypeError):
            return []

    @staticmethod
    def find_reusable_reader(normalized, line_type):
        """Return an existing provider reader clip regardless of its voice.

        Reader voices are intentionally randomized only when a passage is first
        generated. Once exact normalized text exists, changing or reordering the
        configured reader list must not synthesize it again.
        """
        if TTS_PROVIDER.name not in {"elevenlabs", "gemini"} or TTS_PROVIDER.role_for_line_type(line_type) != "reader":
            return None
        try:
            from office.models import AudioClip

            clips = AudioClip.objects.filter(
                filename__startswith=f"{TTS_PROVIDER.media_subdir}/",
                line_type__in=("reader", "html"),
                text=normalized,
            ).order_by("-updated")
            for clip in clips:
                # Preserve reader voice reuse, but never reuse ElevenLabs audio
                # from a different model, pronunciation, or pacing configuration.
                if TTS_PROVIDER.name == "elevenlabs" and str(clip.key) != str(
                    GenericDailyOfficeSerializer.tts_clip_key(clip.voice, normalized)
                ):
                    continue
                if os.path.isfile(clip.file_path) and os.path.getsize(clip.file_path) > 0:
                    return clip
        except Exception:
            pass
        return None

    @staticmethod
    def tts_clip_key(voice, normalized):
        """Deterministic cache key. Includes every input that affects the audio
        (voice, model, speed, steering instructions, text) so any config change
        regenerates the clip."""
        return generate_uuid_from_string(f"{voice} {TTS_PROVIDER.cache_signature()} {normalized}")

    @staticmethod
    def synthesize_speech(voice, text, file_path):
        """Synthesize a line via the active TTS provider and write it to disk.

        Raises on failure and never leaves a partial file behind.
        """
        ensure_generation_allowed()
        # Synthesis can take minutes with retries; never hold a DB connection.
        release_db_connections()
        word_timing = TTS_PROVIDER.synthesize(voice, text, file_path) or []
        if TTS_PROVIDER.name == "gemini":
            from office.gemini_alignment import align_clip

            word_timing = align_clip(TTS_PROVIDER, text, file_path)
        GenericDailyOfficeSerializer.save_word_timing(file_path, word_timing)
        return word_timing

    @staticmethod
    def get_or_create_clip(content, line_type, kind="line", no_generate=False, raise_on_error=False, voice=None):
        """Isolate clip failures and report them without aborting office assembly."""
        try:
            return GenericDailyOfficeSerializer._get_or_create_clip(
                content, line_type, kind, no_generate, raise_on_error=True, voice=voice
            )
        except AudioNotReady:
            raise
        except Exception as exc:
            try:
                bugsnag.notify(
                    exc,
                    context="office_audio_clip",
                    severity="error",
                    metadata={
                        "audio": {
                            "provider": TTS_PROVIDER.name,
                            "kind": kind,
                            "line_type": line_type,
                            **getattr(exc, "retry_details", {}),
                        }
                    },
                )
            except Exception:
                logger.exception("Bugsnag notification failed for an audio clip")
            if raise_on_error:
                raise
            logger.warning("Skipping failed audio clip (provider=%s, kind=%s)", TTS_PROVIDER.name, kind)
            return None, None

    @staticmethod
    def _get_or_create_clip(content, line_type, kind="line", no_generate=False, raise_on_error=False, voice=None):
        """Normalize -> hash -> reuse-or-generate a TTS clip; record it in the DB.

        Returns (file_url, media_relative_path) or (None, None) when the line is
        not spoken or generation fails. Required clips can opt into propagating
        the original synthesis error instead of treating it as missing audio.
        """
        normalized = GenericDailyOfficeSerializer.normalize_tts_text(content)
        collector = AUDIO_CLIP_COLLECTOR.get()
        if collector is not None:
            kwargs = {"no_generate": no_generate}
            if voice:
                kwargs["voice"] = voice
            return collector(normalized, line_type, kind, **kwargs)
        reusable_reader = None if voice else GenericDailyOfficeSerializer.find_reusable_reader(normalized, line_type)
        if reusable_reader:
            if (
                not no_generate
                and not generation_deferred()
                and not reusable_reader.word_timing
                and TTS_PROVIDER.name == "gemini"
            ):
                from office.gemini_alignment import align_clip

                timing = align_clip(TTS_PROVIDER, normalized, reusable_reader.file_path)
                if timing:
                    reusable_reader.word_timing = timing
                    reusable_reader.save(update_fields=["word_timing", "updated"])
                    GenericDailyOfficeSerializer.save_word_timing(reusable_reader.file_path, timing)
            path = settings.MEDIA_URL + reusable_reader.filename
            file_url = f"{audio_base_url()}{path}"
            return file_url, path

        voice = voice or TTS_PROVIDER.voice_for_text(line_type, normalized)
        if not voice:
            return None, None
        key = GenericDailyOfficeSerializer.tts_clip_key(voice, normalized)
        filename = provider_media_name(f"{key}.mp3", create_directory=not no_generate)
        file_path = os.path.join(settings.MEDIA_ROOT, filename)
        exists = os.path.isfile(file_path) and os.path.getsize(file_path) > 0
        path = settings.MEDIA_URL + filename
        file_url = f"{audio_base_url()}{path}"
        if exists:
            word_timing = GenericDailyOfficeSerializer.get_clip_word_timing(path)
            if not word_timing and not no_generate and not generation_deferred() and TTS_PROVIDER.name == "gemini":
                from office.gemini_alignment import align_clip

                word_timing = align_clip(TTS_PROVIDER, normalized, file_path)
                GenericDailyOfficeSerializer.save_word_timing(file_path, word_timing)
            GenericDailyOfficeSerializer.record_audio_clip(
                key,
                filename,
                normalized,
                line_type,
                voice,
                kind,
                file_path,
                word_timing,
            )
            return file_url, path
        if no_generate:
            return file_url, path
        ensure_generation_allowed()
        import fcntl

        # A process-safe lock so concurrent builds never pay twice for one clip.
        with open(f"{file_path}.lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if os.path.isfile(file_path) and os.path.getsize(file_path) > 0:
                word_timing = GenericDailyOfficeSerializer.get_clip_word_timing(path)
            else:
                regenerated = GenericDailyOfficeSerializer.regeneration_reason(key, file_path)
                if regenerated:
                    report_regeneration(TTS_PROVIDER.name, kind, key, regenerated)
                try:
                    word_timing = GenericDailyOfficeSerializer.synthesize_speech(voice, normalized, file_path)
                except Exception:
                    if raise_on_error:
                        raise
                    logger.warning(
                        "Audio clip generation failed (provider=%s, kind=%s)",
                        TTS_PROVIDER.name,
                        kind,
                        exc_info=True,
                    )
                    return None, None
                record_generation(
                    TTS_PROVIDER.name, kind, key, submitted_characters(TTS_PROVIDER, normalized), bool(regenerated)
                )
        if not (os.path.isfile(file_path) and os.path.getsize(file_path) > 0):
            if raise_on_error:
                raise RuntimeError("Audio synthesis returned without a nonempty clip.")
            return None, None
        GenericDailyOfficeSerializer.record_audio_clip(
            key,
            filename,
            normalized,
            line_type,
            voice,
            kind,
            file_path,
            word_timing,
        )
        return file_url, path

    @staticmethod
    def regeneration_reason(key, file_path):
        """Why a clip about to be synthesized was evidently synthesized before, if it was.

        Deliberate rebuilds delete the AudioClip row and sidecar with the file.
        """
        from office.models import AudioClip

        try:
            if AudioClip.objects.filter(key=key).exists():
                return "the audio is missing but its AudioClip record survives"
        except Exception:
            # Accounting must never block audio that is needed now.
            logger.exception("Could not look up the clip's AudioClip record")
        if os.path.isfile(GenericDailyOfficeSerializer.word_timing_sidecar(file_path)):
            return "the audio is missing but its timing sidecar survives"
        if paid_before(key):
            return "this audio was paid for before but never kept"
        return None

    @staticmethod
    def get_line_audio_file(line, no_generate=False):
        return GenericDailyOfficeSerializer.get_or_create_clip(
            line["content"], line["line_type"], kind="line", no_generate=no_generate, voice=line.get("audio_voice")
        )

    @staticmethod
    def get_silence_clip(seconds):
        """Return the path to a cached mono silence mp3 at the provider's sample
        rate. The sample rate is part of the filename so switching TTS providers
        (and thus output rates) never reuses a mismatched cached gap clip."""
        ms = int(round(seconds * 1000))
        sr = TTS_SILENCE_SAMPLE_RATE
        filename = provider_media_name(f"silence_{ms}ms_{sr}.mp3")
        file_path = os.path.join(settings.MEDIA_ROOT, filename)
        if os.path.isfile(file_path) and os.path.getsize(file_path) > 0:
            return file_path
        ensure_generation_allowed()
        cmd = [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"anullsrc=r={TTS_SILENCE_SAMPLE_RATE}:cl=mono",
            "-t",
            str(seconds),
            "-c:a",
            "libmp3lame",
            "-b:a",
            TTS_SILENCE_BITRATE,
            "-ar",
            str(TTS_SILENCE_SAMPLE_RATE),
            "-ac",
            "1",
            file_path,
        ]
        result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if result.returncode != 0 or not os.path.isfile(file_path):
            return None
        GenericDailyOfficeSerializer.record_audio_clip(
            f"silence_{TTS_PROVIDER.media_subdir}_{ms}ms_{sr}", filename, "", "silence", "", "silence", file_path
        )
        return file_path

    @staticmethod
    def reading_voice(text):
        """Assign one persistent reader to the complete passage per provider."""
        if TTS_PROVIDER.name not in {"elevenlabs", "gemini"}:
            return None
        import hashlib
        import fcntl
        from pathlib import Path
        from office.audio_text import reading_text

        text = GenericDailyOfficeSerializer.normalize_tts_text(reading_text(text))
        if not text.strip():
            return None
        key = hashlib.sha256(text.encode()).hexdigest()
        path = Path(settings.MEDIA_ROOT) / TTS_PROVIDER.media_subdir / f"reading_{key}.voice.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(str(path) + ".lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if path.exists():
                return json.loads(path.read_text())["voice"]
            voice = TTS_PROVIDER.voice_for_text("reader", text)
            if voice:
                temporary = path.with_suffix(".part")
                temporary.write_text(json.dumps({"voice": voice}))
                os.replace(temporary, path)
            return voice

    @staticmethod
    def handle_html(line, html=False, no_generate=False, id=None, module="Reading", voice=None):
        """Render reading markers or require every spoken paragraph for playback.

        Display/cache planning may use prospective clip URLs. Playback must fail
        before assembling an office when any paragraph cannot be supplied; clips
        already cached remain available for a subsequent request.
        """
        import re
        from office.audio_text import reading_text

        if "<iframe" in line and html:
            return line
        if "<iframe" in line and not html:
            return []

        lines = []
        audio_files = []

        # Group readings by paragraph (not per-sentence) for a smoother, more
        # natural read. Split after each closing </p> and keep the delimiters so
        # the concatenated display HTML is preserved exactly.
        voice = voice or GenericDailyOfficeSerializer.reading_voice(line)
        paragraphs = re.split(r"(?<=</p>)", line)
        for paragraph in paragraphs:
            if not paragraph.strip():
                lines.append(paragraph)
                continue
            text_without_verses = reading_text(paragraph)
            if not text_without_verses:
                lines.append(paragraph)
                continue
            required = not html and not no_generate
            try:
                url, path = GenericDailyOfficeSerializer.get_or_create_clip(
                    text_without_verses,
                    "reader",
                    kind="reader",
                    no_generate=no_generate,
                    raise_on_error=required,
                    voice=voice,
                )
            except AudioNotReady:
                raise
            except Exception as exc:
                if required:
                    raise ReadingAudioUnavailable() from exc
                raise
            if required and (not url or not path):
                raise ReadingAudioUnavailable()
            if url:
                uuid_match = re.search(r"/uploads/(?:[^/]+/)?([0-9a-fA-F-]+)\.mp3", url)
                if uuid_match:
                    uuid = uuid_match.group(1)
                if id is not None:
                    id = re.sub(r"_[^_]+$", f"_{uuid}", id)
                lines.append(f"<span data-line-id='{id}'></span>{paragraph}")
                word_timing = [
                    {**word, "id": id, "speaker": "reader"}
                    for word in GenericDailyOfficeSerializer.get_clip_word_timing(path, text_without_verses)
                ]
                audio_files.append(
                    {
                        "line_id": id,
                        "url": url,
                        "path": path,
                        "module": module,
                        "word_timing": word_timing,
                    }
                )
            else:
                lines.append(paragraph)
        result = "".join(lines)

        if html:
            result = result.replace("--end of footnotes-->", "").replace("--end of crossrefs-->", "")
            result = result.strip()
            return result

        return audio_files

    @staticmethod
    def get_single_track(tracks):

        def get_audio_duration(file_path):
            audio = MP3(file_path)
            return audio.info.length

        tracks = [
            {
                "path": os.path.join(settings.MEDIA_ROOT, track["path"].removeprefix(settings.MEDIA_URL).lstrip("/")),
                "name": track["module"],
                "id": track["line_id"],
                "member_ids": track.get("member_ids") or [track["line_id"]],
                "text": track.get("text"),
                "word_timing": track.get("word_timing") or [],
                "highlighting_available": track.get("highlighting_available", True),
                "silence_before": track.get("silence_before") or 0,
                "silence_after": track.get("silence_after") or 0,
                "skip_gap_before": track.get("skip_gap_before", False),
            }
            for track in tracks
            if track.get("path")
        ]
        mp3_files = [track for track in tracks if os.path.exists(track["path"])]

        # No usable source clips (e.g. TTS synthesis failed): don't advertise a
        # combined track that would 404 and crash the player. Returning an empty
        # list makes the client treat audio as unavailable and hide the player.
        if not mp3_files:
            return []

        def silence_pad(seconds):
            """(clip_path, duration) for an arbitrary silence length, or (None, 0)."""
            if not seconds or seconds <= 0:
                return None, 0
            clip = GenericDailyOfficeSerializer.get_silence_clip(seconds)
            dur = get_audio_duration(clip) if clip and os.path.exists(clip) else 0
            return clip, dur

        # Cached silence clips inserted between speaker groups (short) and modules
        # (longer) for more natural pacing. They share the TTS output sample rate
        # and channel layout so ffmpeg can still concatenate with `-c copy`.
        gap_group_clip = GenericDailyOfficeSerializer.get_silence_clip(TTS_GAP_GROUP)
        gap_module_clip = GenericDailyOfficeSerializer.get_silence_clip(TTS_GAP_MODULE)
        gap_group_dur = get_audio_duration(gap_group_clip) if gap_group_clip and os.path.exists(gap_group_clip) else 0
        gap_module_dur = (
            get_audio_duration(gap_module_clip) if gap_module_clip and os.path.exists(gap_module_clip) else 0
        )
        # Optional near-zero gap used only before a bare Amen/Alleluia response.
        gap_amen_clip = GenericDailyOfficeSerializer.get_silence_clip(TTS_GAP_AMEN) if TTS_GAP_AMEN > 0 else None
        gap_amen_dur = get_audio_duration(gap_amen_clip) if gap_amen_clip and os.path.exists(gap_amen_clip) else 0

        concat_paths = []
        track_list = []
        short_track_list = []
        word_track_list = []
        start_time = 0
        name = ""
        first = True
        for track in mp3_files:
            is_new_module = track["name"] != name
            if not first and not track["skip_gap_before"]:
                # A bare "Amen"/"Alleluia" should reply almost immediately, so it
                # overrides the usual group/module pause with a short breath.
                if is_immediate_response(track.get("text")):
                    gap_clip = gap_amen_clip
                    gap_dur = gap_amen_dur
                elif is_new_module:
                    gap_clip = gap_module_clip
                    gap_dur = gap_module_dur
                else:
                    gap_clip = gap_group_clip
                    gap_dur = gap_group_dur
                if gap_clip:
                    concat_paths.append(os.path.abspath(gap_clip))
                    start_time += gap_dur
            first = False
            # Explicit per-item silence padding (decimals allowed), added on top
            # of the normal pacing gap. Applied even to the first track.
            sb_clip, sb_dur = silence_pad(track["silence_before"])
            if sb_clip:
                concat_paths.append(os.path.abspath(sb_clip))
                start_time += sb_dur
            concat_paths.append(os.path.abspath(track["path"]))
            if is_new_module:
                name = track["name"]
                track_list.append({"name": track["name"], "start_time": start_time})
            clip_duration = get_audio_duration(track["path"])
            for member_id in track["member_ids"]:
                short_track_list.append(
                    {
                        "id": member_id,
                        "start_time": start_time,
                        "end_time": start_time + clip_duration,
                        "highlighting_available": track["highlighting_available"],
                    }
                )
            for word in track["word_timing"]:
                word_track_list.append(
                    {
                        "id": word["id"],
                        "speaker": word.get("speaker"),
                        "provider": TTS_PROVIDER.name,
                        "word": word["word"],
                        "start_time": start_time + word["start_time"],
                        "end_time": start_time + word["end_time"],
                    }
                )
            start_time += clip_duration
            sa_clip, sa_dur = silence_pad(track["silence_after"])
            if sa_clip:
                concat_paths.append(os.path.abspath(sa_clip))
                start_time += sa_dur

        # Segment start_times are summed from each source clip's reported length,
        # but the concatenated file is re-encoded (office/combined_track.py) and ends up a hair
        # shorter per clip; over a whole office that drift makes "jump to" land a
        # few seconds late. Rescale the timeline to the actual output duration so
        # timestamps line up with what the browser actually plays.
        computed_total = start_time

        def rescale_segments(actual_total):
            if not (computed_total and actual_total and actual_total > 0):
                return
            scale = actual_total / computed_total
            for segment in track_list:
                segment["start_time"] *= scale
            for segment in short_track_list:
                segment["start_time"] *= scale
                segment["end_time"] *= scale
            for word in word_track_list:
                word["start_time"] *= scale
                word["end_time"] *= scale

        # The silence entries are part of the concat list, so the hash naturally
        # changes when gaps change and the concatenated file is rebuilt. The
        # "cbr1" marker also busts the cache for the CBR re-encode in office/combined_track.py.
        full_string = "cbr1 " + " ".join(concat_paths)
        audio_id = generate_uuid_from_string(full_string)
        filename = provider_media_name(f"{audio_id}.mp3")
        file_path = os.path.join(settings.MEDIA_ROOT, filename)
        path = settings.MEDIA_URL + filename
        file_url = f"{audio_base_url()}/api/v1/audio_track/{filename}"

        # Reuse a complete track or build one atomically under a per-track lock,
        # so a request never serves (or caches forever) a half-encoded file.
        # See office/combined_track.py.
        duration = ensure_combined_track(concat_paths, file_path, computed_total, TTS_SILENCE_SAMPLE_RATE)

        # Only advertise the combined track if it was actually produced. If
        # ffmpeg failed (or produced nothing), return empty so the client hides
        # the player instead of loading a 404 and throwing NotSupportedError.
        if not duration:
            return []

        # The timeline must never run past the file: scale it to the real length.
        rescale_segments(duration)
        return file_url, path, track_list, short_track_list, word_track_list

    def get_audio(self, obj):
        # Never synthesize/serve audio outside the supported English + ESV/KJV
        # combination. obj.settings is a dict, so read the keys (the old
        # attribute check silently never fired).
        office_settings = getattr(obj, "settings", None) or {}
        if not audio_available(
            office_settings.get("bible_translation", "esv"),
            office_settings.get("display_language", "english"),
        ):
            return []
        modules = spoken_psalm_sections(self.get_modules(obj))
        if TTS_PROVIDER.name in {"gemini", "elevenlabs"}:
            # Copy only the audio representation; printed prayer text is unchanged.
            modules = [
                {
                    **module,
                    "lines": [
                        (
                            {**line, "content": INTERCESSION_INVITATION, "silence_after": 0, "audio_break_after": True}
                            if module["name"] == INTERCESSION_MODULE and line["line_type"] == "speaker"
                            else line
                        )
                        for line in module["lines"]
                    ],
                }
                for module in modules
            ]
        spoken_types = [
            "reader",
            "leader",
            "congregation",
            "leader_dialogue",
            "congregation_dialogue",
            # Audio-only narration in the leader voice; never rendered visually.
            "speaker",
        ]
        tracks = []
        headings = []
        # Extra silence (seconds) accumulated from lines that do not themselves
        # produce audio (rubrics, spacers, headings, ...) plus explicit
        # silence_before values, to be prepended to the next real track.
        pending_before = [0.0]
        dialogue = None
        if TTS_PROVIDER.name == "elevenlabs" and TTS_PROVIDER.model in {"eleven_v4", "eleven_v4_turbo"}:
            from office.elevenlabs_dialogue import DialogueSession

            dialogue = DialogueSession(TTS_PROVIDER)

        def line_silence(line, key):
            try:
                return float(line.get(key) or 0)
            except (TypeError, ValueError):
                return 0.0

        def flush_group(group_buffer, module_name):
            """Synthesize a run of consecutive same-voice lines as one clip.

            Grouping keeps blocks like the confession from sounding disjointed.
            Every constituent line id is kept so the player can still scroll to
            the block (all pointing at the group's start time).
            """
            if not group_buffer:
                return
            if dialogue is not None:
                try:
                    chunks = list(dialogue.chunks(group_buffer, self.normalize_tts_text))
                except Exception as exc:
                    try:
                        bugsnag.notify(exc, severity="error", context="office_audio_dialogue")
                    except Exception:
                        logger.exception("Bugsnag dialogue reporting failed")
                    dialogue.reset()
                    raise DialogueAudioUnavailable() from exc
                for position, chunk in enumerate(chunks):
                    path, timing = dialogue.clip(chunk)
                    if not path:
                        raise DialogueAudioUnavailable()
                    if path:
                        tracks.append(
                            {
                                "line_id": chunk[0]["id"],
                                "member_ids": list(dict.fromkeys(line["id"] for line in chunk)),
                                "module": module_name,
                                "text": " ".join(line["content"] for line in chunk),
                                "url": f"{audio_base_url()}{path}",
                                "path": path,
                                "word_timing": timing,
                                "highlighting_available": dialogue.highlighting_available,
                                "silence_before": pending_before[0]
                                + (line_silence(group_buffer[0], "silence_before") if position == 0 else 0),
                                "silence_after": (
                                    line_silence(group_buffer[-1], "silence_after")
                                    if position == len(chunks) - 1
                                    else 0
                                ),
                            }
                        )
                        pending_before[0] = 0
                group_buffer.clear()
                return
            # Join consecutive same-speaker lines with spaces (not newlines) and
            # collapse any internal line breaks so blocks like the confession are
            # synthesized as one flowing request instead of feeling chopped.
            merged_text = " ".join(line["content"] for line in group_buffer)
            merged_text = re.sub(r"\s+", " ", merged_text).strip()
            line_type = group_buffer[0]["line_type"]
            kind = "group" if len(group_buffer) > 1 else "line"
            normalized_merged = self.normalize_tts_text(merged_text)
            # silence_before of the first line and silence_after of the last line
            # bracket the whole group; any accumulated pending silence is folded
            # into the leading pad so it lands right before this clip.
            silence_before = pending_before[0] + line_silence(group_buffer[0], "silence_before")
            silence_after = line_silence(group_buffer[-1], "silence_after")
            url, path = self.get_or_create_clip(
                merged_text, line_type, kind=kind, voice=group_buffer[0].get("audio_voice")
            )
            if path:
                # Associate each aligned word with the rendered source line.
                # This preserves precise highlighting even when several
                # same-role lines are synthesized as one natural-flowing clip.
                member_ranges = []
                search_from = 0
                for line in group_buffer:
                    normalized_line = self.normalize_tts_text(line["content"])
                    start = normalized_merged.find(normalized_line, search_from)
                    if start < 0:
                        start = search_from
                    end = start + len(normalized_line)
                    member_ranges.append((start, end, line["id"]))
                    search_from = end

                word_timing = []
                for word in self.get_clip_word_timing(path, normalized_merged):
                    char_start = word.get("char_start", 0)
                    line_id = member_ranges[-1][2]
                    for start, end, member_id in member_ranges:
                        if start <= char_start < end:
                            line_id = member_id
                            break
                    word_timing.append(
                        {
                            **word,
                            "id": line_id,
                            "speaker": TTS_PROVIDER.role_for_line_type(line_type),
                        }
                    )
                pending_before[0] = 0.0
                tracks.append(
                    {
                        "line_id": group_buffer[0]["id"],
                        "member_ids": [line["id"] for line in group_buffer],
                        "module": module_name,
                        "text": merged_text,
                        "url": url,
                        "path": path,
                        "word_timing": word_timing,
                        "silence_before": silence_before,
                        "silence_after": silence_after,
                    }
                )
            else:
                # Clip generation failed: keep the silence so it is not lost.
                pending_before[0] = silence_before + silence_after
            group_buffer.clear()

        for module in modules:
            group_buffer = []
            for i, line in enumerate(module["lines"]):
                if line["line_type"] in ["heading"]:
                    flush_group(group_buffer, module["name"])
                    j = i
                    look_ahead_line = module["lines"][j + 1] if j + 1 < len(module["lines"]) else None
                    if look_ahead_line is None:
                        continue
                    while j + 1 < len(module["lines"]) and (
                        look_ahead_line["line_type"] not in spoken_types + ["html"]
                        or "iframe" in look_ahead_line["content"]
                    ):
                        look_ahead_line = module["lines"][j + 1]
                        j = j + 1
                    if (
                        look_ahead_line["line_type"] not in spoken_types + ["html"]
                        or "iframe" in look_ahead_line["content"]
                    ):
                        continue
                    headings.append({"heading": line["content"], "next_id": look_ahead_line["id"]})

                if line["line_type"] == "html" and "<iframe" in line["content"]:
                    flush_group(group_buffer, module["name"])
                    # An iframe produces no audio; carry any requested silence
                    # forward to the next real track.
                    pending_before[0] += line_silence(line, "silence_before") + line_silence(line, "silence_after")
                    continue
                if line["line_type"] == "html":
                    flush_group(group_buffer, module["name"])
                    if dialogue is not None:
                        dialogue.reset()
                    temp_id = "_".join([line["id"].split("_")[0], line["id"].split("_")[-1]])
                    html_tracks = self.handle_html(
                        line["content"], id=temp_id, module=module["name"], voice=line.get("audio_voice")
                    )
                    if html_tracks:
                        # Pad the first/last reading clip; fold in pending silence.
                        html_tracks[0]["silence_before"] = (
                            (html_tracks[0].get("silence_before") or 0)
                            + pending_before[0]
                            + line_silence(line, "silence_before")
                        )
                        html_tracks[-1]["silence_after"] = (html_tracks[-1].get("silence_after") or 0) + line_silence(
                            line, "silence_after"
                        )
                        pending_before[0] = 0.0
                        tracks = tracks + html_tracks
                    else:
                        pending_before[0] += line_silence(line, "silence_before") + line_silence(line, "silence_after")
                elif line["line_type"] in spoken_types:
                    role = TTS_PROVIDER.role_for_line_type(line["line_type"])
                    same_role = dialogue is not None or (
                        bool(group_buffer) and TTS_PROVIDER.role_for_line_type(group_buffer[0]["line_type"]) == role
                    )
                    # A line requesting silence before it starts a fresh clip so
                    # the pause can be placed at exactly that point.
                    if group_buffer and (not same_role or line_silence(line, "silence_before") > 0):
                        flush_group(group_buffer, module["name"])
                    group_buffer.append(line)
                    # A line requesting silence after it ends the clip here so the
                    # pause follows it (rather than a later line in the group).
                    if line_silence(line, "silence_after") > 0 or line.get("audio_break_after"):
                        flush_group(group_buffer, module["name"])
                else:
                    # Any other non-spoken line (heading, rubric, citation, ...)
                    # separates speaker turns and gets its own natural pause. Its
                    # silence padding accrues to the next real track.
                    # Dialogue keeps one request across a spacer (a stanza
                    # break), but not across a heading or rubric: those mark
                    # where a date's collect, psalm, or sentence meets the fixed
                    # texts, so the fixed texts keep their cache keys every day.
                    if (
                        dialogue is None
                        or line["line_type"] != "spacer"
                        or line.get("audio_break")
                        or line_silence(line, "silence_before")
                        or line_silence(line, "silence_after")
                    ):
                        flush_group(group_buffer, module["name"])
                    pending_before[0] += line_silence(line, "silence_before") + line_silence(line, "silence_after")
            flush_group(group_buffer, module["name"])

        tracks = [track for track in tracks if track]
        headings = [heading for heading in headings if heading]
        if AUDIO_CLIP_COLLECTOR.get() is not None:
            from office.audio_ceremony import announcement

            self.get_or_create_clip(announcement(obj), "speaker")
            return {"tracks": tracks, "headings": headings, "single_track": None}
        if TTS_PROVIDER.name in {"gemini", "elevenlabs"}:
            tracks = frame_tracks(obj, tracks, self, audio_base_url())
        if not generation_deferred():
            # Assembling the combined track runs ffmpeg; don't hold a DB connection.
            release_db_connections()
        single_track = self.get_single_track(tracks)

        return {"tracks": tracks, "headings": headings, "single_track": single_track}


class OfficeSerializer(GenericDailyOfficeSerializer):
    calendar_day = DaySerializer(source="date")
    modules = serializers.SerializerMethodField()


class OfficeAudioSerializer(GenericDailyOfficeSerializer):
    audio = serializers.SerializerMethodField()


def reading_format(name, citation, text, testament, cycle=None, reading_number=None):
    return {
        "name": name,
        "citation": citation.replace(",", ", "),
        "text": text,
        "testament": testament,
        "cycle": cycle,
        "reading_number": reading_number,
    }


def morning_prayer_30_day_psalms(obj):
    count = len(obj.thirty_day_psalter_day.mp_psalms.split(","))
    plural = "s" if count > 1 else ""
    name = f"The Psalm{plural}"
    citation = obj.thirty_day_psalter_day.mp_psalms.replace(",", ", ")
    citation = f"Psalm{plural} {citation}"
    psalm_style = obj.settings["psalm_style"]
    full = reading_format(
        name=name,
        citation=citation,
        text=get_psalms(
            obj.thirty_day_psalter_day.mp_psalms,
            simplified_citations=True,
            language_style=obj.psalms,
            headings=obj.style,
            display_language=obj.settings.get("display_language", "english"),
        ),
        testament="OT",
        cycle="30",
        reading_number=0,
    )
    abbreviated = full
    return {
        "full": full,
        "abbreviated": abbreviated,
    }


def evening_prayer_30_day_psalms(obj):
    count = len(obj.thirty_day_psalter_day.ep_psalms.split(","))
    plural = "s" if count > 1 else ""
    name = f"The Psalm{plural}"
    citation = obj.thirty_day_psalter_day.ep_psalms.replace(",", ", ")
    citation = f"Psalm{plural} {citation}"
    psalm_style = obj.settings["psalm_style"]
    full = reading_format(
        name=name,
        citation=citation,
        text=get_psalms(
            obj.thirty_day_psalter_day.ep_psalms,
            simplified_citations=True,
            language_style=obj.psalms,
            headings=obj.style,
            display_language=obj.settings.get("display_language", "english"),
        ),
        testament="OT",
        cycle="30",
        reading_number=0,
    )
    abbreviated = full
    return {
        "full": full,
        "abbreviated": abbreviated,
    }


def standard_morning_prayer_60_day_psalms(obj):
    count = len(obj.standard_readings.mp_psalms.split(","))
    plural = "s" if count > 1 else ""
    name = f"The Psalm{plural}"
    citation = obj.standard_readings.mp_psalms.replace(",", ", ").replace("or", " or Psalm ")
    citation = f"Psalm{plural} {citation}"
    psalm_style = obj.settings["psalm_style"]
    full = reading_format(
        name=name,
        citation=citation,
        text=get_psalms(
            obj.standard_readings.mp_psalms, simplified_citations=True, language_style=obj.psalms, headings=obj.style
        ),
        testament="OT",
        cycle="60",
        reading_number=0,
    )
    abbreviated = full
    return {
        "full": full,
        "abbreviated": abbreviated,
    }


def standard_evening_prayer_60_day_psalms(obj):
    count = len(obj.standard_readings.ep_psalms.split(","))
    plural = "s" if count > 1 else ""
    name = f"The Psalm{plural}"
    citation = obj.standard_readings.ep_psalms.replace(",", ", ")
    citation = f"Psalm{plural} {citation}"
    psalm_style = obj.settings["psalm_style"]
    full = reading_format(
        name=name,
        citation=citation,
        text=get_psalms(
            obj.standard_readings.ep_psalms, simplified_citations=True, language_style=obj.psalms, headings=obj.style
        ),
        testament="OT",
        cycle="60",
        reading_number=0,
    )
    abbreviated = full
    return {
        "full": full,
        "abbreviated": abbreviated,
    }


def holy_day_morning_prayer_60_day_psalms(obj):
    count = len(obj.holy_day_readings.mp_psalms.split(","))
    plural = "s" if count > 1 else ""
    name = f"The Psalm{plural}"
    citation = obj.holy_day_readings.mp_psalms.replace(",", ", ")
    citation = f"Psalm{plural} {citation}"
    psalm_style = obj.settings["psalm_style"]
    full = reading_format(
        name=name,
        citation=citation,
        text=get_psalms(
            obj.holy_day_readings.mp_psalms, simplified_citations=True, language_style=obj.psalms, headings=obj.style
        ),
        testament="OT",
        cycle="60",
        reading_number=0,
    )
    abbreviated = full
    return {
        "full": full,
        "abbreviated": abbreviated,
    }


def holy_day_evening_prayer_60_day_psalms(obj):
    count = len(obj.holy_day_readings.ep_psalms.split(","))
    plural = "s" if count > 1 else ""
    name = f"The Psalm{plural}"
    citation = obj.holy_day_readings.ep_psalms.replace(",", ", ")
    citation = f"Psalm{plural} {citation}"
    psalm_style = obj.settings["psalm_style"]
    full = reading_format(
        name=name,
        citation=citation,
        text=get_psalms(
            obj.holy_day_readings.ep_psalms, simplified_citations=True, language_style=obj.psalms, headings=obj.style
        ),
        testament="OT",
        cycle="60",
        reading_number=0,
    )
    abbreviated = full
    return {
        "full": full,
        "abbreviated": abbreviated,
    }


def office_lesson_formats(obj, day, office, number):
    """Readings overview uses the same first-lesson resolver as the Offices."""
    selected_office = office
    if obj.settings.get("apocrypha_readings") == "alternate" and int(obj.settings.get("reading_cycle", 1)) == 2:
        selected_office = "ep" if obj.date.date.year % 2 == 0 else "mp"
    field = f"{selected_office}_reading_{number}"
    result = {}
    for length in ("full", "abbreviated"):
        selection = None
        if number == 1:
            selection = alternate_first_lesson(
                day, office, obj.settings, obj.date.date.year, obj.translation, length == "abbreviated"
            )
        selected_field = field
        if length == "abbreviated" and getattr(day, field + "_abbreviated", None):
            selected_field += "_abbreviated"
        result[length] = reading_format(
            name="The First Lesson" if number == 1 else "The Second Lesson",
            citation=selection.passage if selection else getattr(day, selected_field),
            text=selection.text if selection else day.passage_to_text(selected_field, obj.translation),
            testament=selection.testament if selection else getattr(day, field + "_testament"),
            reading_number=number,
        )
    return result


def holy_day_morning_prayer_reading_1(obj):
    return office_lesson_formats(obj, obj.holy_day_readings, "mp", 1)


def holy_day_morning_prayer_reading_2(obj):
    return office_lesson_formats(obj, obj.holy_day_readings, "mp", 2)


def holy_day_evening_prayer_reading_1(obj):
    return office_lesson_formats(obj, obj.holy_day_readings, "ep", 1)


def holy_day_evening_prayer_reading_2(obj):
    return office_lesson_formats(obj, obj.holy_day_readings, "ep", 2)


def standard_morning_prayer_reading_1(obj):
    return office_lesson_formats(obj, obj.standard_readings, "mp", 1)


def standard_morning_prayer_reading_2(obj):
    return office_lesson_formats(obj, obj.standard_readings, "mp", 2)


def standard_evening_prayer_reading_1(obj):
    return office_lesson_formats(obj, obj.standard_readings, "ep", 1)


def standard_evening_prayer_reading_2(obj):
    return office_lesson_formats(obj, obj.standard_readings, "ep", 2)


def get_reading_name_from_reading_number(reading):
    reading_number = reading.reading_number
    service = reading.service
    book = reading.book
    testament = reading.testament
    reading_type = reading.reading_type

    if service == "Easter Vigil":
        if reading_type == "epistle":
            return "The Epistle"
        if reading_type == "gospel":
            return "The Gospel"
        if book == "Psalms":
            return "A Psalm"
        if book == "-":
            return "A Canticle"
        return "Vigil Lesson"

    names = {
        1: "The First Lesson",
        2: "The Psalm",
        3: "The Second Lesson",
        4: "The Gospel",
    }
    return names[reading_number]


def adapt_christmas_collect(text, commemoration):
    if "FERIA" in commemoration.rank.name:
        text = text.replace("and to be born [this day] of a pure virgin:", "and to be born of a pure virgin:")
        text = text.replace("and [as at this time] to be born of a pure Virgin:", "and to be born of a pure Virgin:")
    else:
        text = text.replace("and to be born [this day] of a pure virgin:", "and to be born this day of a pure virgin:")
        text = text.replace(
            "and [as at this time] to be born of a pure Virgin:",
            "and as at this time to be born of a pure Virgin:",
        )
    return text


def get_collects_for_readings(service, commemoration, calendar_date, style="contemporary"):
    attr = "traditional_text" if style == "traditional" else "text"
    if calendar_date.proper and commemoration.rank.name in ["FERIA", "SUNDAY"]:
        return [getattr(calendar_date.proper.collect_1, attr)]
    if commemoration.collect_eve:
        if "Vigil" in commemoration.name or "Eve of" in commemoration.name or "Easter Vigil" in service:
            return [getattr(commemoration.collect_eve, attr)]
    if commemoration.collect_1:
        collects = [getattr(commemoration.collect_1, attr)]
        if commemoration.collect_2:
            collects.append(getattr(commemoration.collect_2, attr))
    else:
        collects = [getattr(commemoration.morning_prayer_collect, attr)]
    collects = [adapt_christmas_collect(collect, commemoration) for collect in collects]

    return collects


def service_readings_to_citations(readings):
    groups = defaultdict(list)

    for reading in readings:
        citations = {
            "full": reading["full"]["citation"],
            "abbreviated": reading["abbreviated"]["citation"],
        }
        groups[reading["full"]["reading_number"]].append(citations)

    return groups


def mass_readings(
    commemoration, mass_year, calendar_date, translation="esv", psalm_style="contemporary", display_language="english"
):
    readings = commemoration.get_all_mass_readings_for_year(mass_year)
    passages = []
    for reading in readings:
        passages.append(reading.long_citation)
        if reading.short_citation:
            passages.append(reading.short_citation)
    final_readings = {}
    for reading in readings:
        service_name = reading.service or "-"
        name = get_reading_name_from_reading_number(reading)
        full = reading_format(
            name=name,
            citation=reading.long_citation,
            text=(
                getattr(reading.long_scripture, translation)
                if "psalm" not in reading.long_citation.lower()
                else get_psalms(
                    reading.long_citation.replace("Psalms", ""),
                    simplified_citations=True,
                    language_style=psalm_style,
                    headings="none",
                    display_language=display_language,
                )
            ),
            testament=reading.testament,
            reading_number=reading.reading_number,
        )
        abbreviated = full
        if reading.short_citation:
            abbreviated = reading_format(
                name=name,
                citation=reading.short_citation,
                text=(
                    getattr(reading.short_scripture, translation)
                    if "psalm" not in reading.short_citation.lower()
                    else get_psalms(
                        reading.short_citation.replace("Psalms", ""),
                        simplified_citations=True,
                        language_style=psalm_style,
                        headings="none",
                        display_language=display_language,
                    )
                ),
                testament=reading.testament,
            )
        if service_name not in final_readings.keys():
            final_readings[service_name] = []
        final_readings[service_name].append(
            {
                "full": full,
                "abbreviated": abbreviated,
            }
        )
    result = {}
    for service, readings in final_readings.items():
        result[service] = {
            "collects": get_collects_for_readings(service, commemoration, calendar_date),
            "traditional_collects": get_collects_for_readings(
                service, commemoration, calendar_date, style="traditional"
            ),
            "readings": final_readings[service],
            "citations": service_readings_to_citations(final_readings[service]),
            "type": "mass",
        }
    return result


def prepare_reading_texts(services, settings=None):
    """Apply the Offices' display rules for scripture text to the Readings page."""
    hide_verse_numbers = (settings or {}).get("reading_verse_numbers", "show") == "hide"
    for service in services.values():
        for reading in service["readings"]:
            for length in ("full", "abbreviated"):
                version = reading[length]
                version["text"] = Scripture.without_opening_chapter_number(version["text"])
                if hide_verse_numbers:
                    # Psalms included: their verse numbers use the same versenum markers.
                    version["text"] = Scripture.no_verse_numbers(version["text"])


class ReadingsSerializer(serializers.Serializer):
    services = serializers.SerializerMethodField()
    calendarDate = DaySerializer(source="date")

    def get_services(self, obj):
        services = {}
        if obj.holy_day_readings:
            name = obj.holy_day_readings.commemoration.name
            services[f"Morning Prayer ({name})"] = [
                morning_prayer_30_day_psalms(obj),
                holy_day_morning_prayer_60_day_psalms(obj),
                holy_day_morning_prayer_reading_1(obj),
                holy_day_morning_prayer_reading_2(obj),
            ]
            services[f"Evening Prayer ({name})"] = [
                evening_prayer_30_day_psalms(obj),
                holy_day_evening_prayer_60_day_psalms(obj),
                holy_day_evening_prayer_reading_1(obj),
                holy_day_evening_prayer_reading_2(obj),
            ]
            services["Morning Prayer (Sequential)"] = [
                morning_prayer_30_day_psalms(obj),
                standard_morning_prayer_60_day_psalms(obj),
                standard_morning_prayer_reading_1(obj),
                standard_morning_prayer_reading_2(obj),
            ]
            services["Evening Prayer (Sequential)"] = [
                evening_prayer_30_day_psalms(obj),
                standard_evening_prayer_60_day_psalms(obj),
                standard_evening_prayer_reading_1(obj),
                standard_evening_prayer_reading_2(obj),
            ]
        else:
            name = f" ({obj.date.primary.name})" if obj.standard_readings.holy_day_name else ""
            services[f"Morning Prayer{name}"] = [
                morning_prayer_30_day_psalms(obj),
                standard_morning_prayer_60_day_psalms(obj),
                standard_morning_prayer_reading_1(obj),
                standard_morning_prayer_reading_2(obj),
            ]
            services[f"Evening Prayer{name}"] = [
                evening_prayer_30_day_psalms(obj),
                standard_evening_prayer_60_day_psalms(obj),
                standard_evening_prayer_reading_1(obj),
                standard_evening_prayer_reading_2(obj),
            ]
        for key, value in services.items():
            services[key] = {
                "collects": [],
                "traditional_collects": [],
                "readings": value,
                "type": "daily_office",
                "name": key,
            }
        ferias = {}
        non_ferias = {}
        for commemoration in obj.date.morning_and_evening:
            masses = mass_readings(
                commemoration,
                obj.mass_year,
                obj.date,
                obj.translation,
                obj.psalms,
                display_language=obj.settings.get("display_language", "english"),
            )
            for mass, readings in masses.items():
                name = f"{commemoration.name} ({mass}) " if mass not in ["", "-"] else f"{commemoration.name}"
                if "FERIA" in commemoration.rank.name:
                    ferias[name] = readings
                    ferias[name]["name"] = name
                    ferias[name]["rank"] = commemoration.rank.name
                else:
                    non_ferias[name] = readings
                    non_ferias[name]["name"] = name
                    non_ferias[name]["rank"] = commemoration.rank.name
        services.update(non_ferias)
        services.update(ferias)
        prepare_reading_texts(services, obj.settings)
        return services


class AudioViewSet(ViewSet):
    permission_classes = [AllowAny]

    @csrf_exempt
    def retrieve(self, request):
        data = json.loads(request.body)
        content = data.get("content", None)
        if not content:
            return Response({"path": ""})
        # Only English ESV/KJV offices ever get audio; honor the office's
        # translation/language when the caller supplies them.
        if not audio_available(
            data.get("bible_translation", "esv"),
            data.get("display_language", "english"),
        ):
            return Response({"path": ""})
        line_type = data.get("line_type", "leader")
        # Shares the same voice map, pronunciation normalization, hashing, and DB
        # tracking as the batch path so identical text yields identical clips.
        normalized = GenericDailyOfficeSerializer.normalize_tts_text(content)
        reusable_reader = GenericDailyOfficeSerializer.find_reusable_reader(normalized, line_type)
        if reusable_reader:
            return Response({"path": request.build_absolute_uri(settings.MEDIA_URL + reusable_reader.filename)})
        voice = TTS_PROVIDER.voice_for_text(line_type, normalized)
        if not voice:
            return Response({"path": ""})
        key = GenericDailyOfficeSerializer.tts_clip_key(voice, normalized)
        filename = provider_media_name(f"{key}.mp3")
        file_path = os.path.join(settings.MEDIA_ROOT, filename)
        exists = os.path.isfile(file_path) and os.path.getsize(file_path) > 0
        file_url = request.build_absolute_uri(settings.MEDIA_URL + filename)
        if exists:
            GenericDailyOfficeSerializer.record_audio_clip(
                key, filename, normalized, line_type, voice, "line", file_path
            )
            return Response({"path": file_url})
        # Synthesize outside the request (see office/audio_builds.py); the
        # caller retries and then gets the same path through the branches above.
        audio_builds.schedule(
            f"clip:{filename}",
            lambda: GenericDailyOfficeSerializer.get_or_create_clip(content, line_type, raise_on_error=True)[1],
        )
        retry_after = settings.AUDIO_BUILD_RETRY_AFTER
        return Response(
            {"path": "", "status": "preparing", "retry_after": retry_after},
            status=202,
            headers={"Retry-After": str(retry_after), "Cache-Control": "no-store"},
        )


class MorningPrayerView(OfficeAPIView):
    def get(self, request, year, month, day):
        return self.office_response(request, MorningPrayer, year, month, day)


class FamilyMorningPrayerView(OfficeAPIView):
    def get(self, request, year, month, day):
        return self.office_response(request, FamilyMorningPrayer, year, month, day)


class FamilyMiddayPrayerView(OfficeAPIView):
    def get(self, request, year, month, day):
        return self.office_response(request, FamilyMiddayPrayer, year, month, day)


class FamilyEarlyEveningPrayerView(OfficeAPIView):
    def get(self, request, year, month, day):
        return self.office_response(request, FamilyEarlyEveningPrayer, year, month, day)


class FamilyCloseOfDayPrayerView(OfficeAPIView):
    def get(self, request, year, month, day):
        return self.office_response(request, FamilyCloseOfDayPrayer, year, month, day)


class EveningPrayerView(OfficeAPIView):
    def get(self, request, year, month, day):
        return self.office_response(request, EveningPrayer, year, month, day)


class MiddayPrayerView(OfficeAPIView):
    def get(self, request, year, month, day):
        return self.office_response(request, MiddayPrayer, year, month, day)


class ComplineView(OfficeAPIView):
    def get(self, request, year, month, day):
        return self.office_response(request, Compline, year, month, day)


class ReadingsView(OfficeAPIView):
    def get(self, request, year, month, day):
        translation = Scripture.normalize_bible_translation(request.GET.get("translation", "esv"))
        psalms = request.GET.get("psalms", "contemporary")
        style = request.GET.get("style", "whole_verse")
        office = Readings(request, year, month, day, translation, psalms, style)
        serializer = ReadingsSerializer(office)
        return Response(serializer.data)


class CommemorationsView(OfficeAPIView):
    def get(self, request, uuid):
        commemoration = get_object_or_404(Commemoration, pk=uuid)
        serializer = CommemorationSerializer(commemoration)
        return Response(serializer.data)


class GreatLitanyAloneModule(Module):
    def __init__(self, style, portion="both", *args, **kwargs):
        self.style = style
        self.portion = portion
        self.name = self.build_name(self.style, self.portion)
        super().__init__(*args, **kwargs)

    @staticmethod
    def build_name(style, portion):
        name = ""
        if portion == "both":
            name += "The Great Litany and the Supplication"
        if portion == "litany":
            name += "The Great Litany (with short ending)"
        if portion == "supplication":
            name += "The Supplication"

        if style == "traditional":
            name += " (Traditional)"

        if style == "contemporary":
            name += " (Contemporary)"

        return name

    def get_lines(self):
        style = self.style
        kyrie = self._ftl("kyrie_contemporary") if style == "contemporary" else self._ftl("kyrie_traditional")
        pater = self._ftl("pater_contemporary") if style == "contemporary" else self._ftl("pater_traditional")
        template = "great_litany_traditional" if style == "traditional" else "great_litany"
        supplication_template = "supplication_traditional" if style == "traditional" else "supplication"
        supplication_optional_template = (
            "supplication_optional_traditional" if style == "traditional" else "supplication_optional"
        )
        short_ending_template = (
            "great_litany_short_ending_traditional" if style == "traditional" else "great_litany_short_ending"
        )

        if self.portion == "both":
            return (
                self._ftl(template)
                + [Line("", "spacer")]
                + kyrie
                + [Line("", "spacer")]
                + pater
                + [Line("", "spacer")]
                + self._ftl(supplication_template)
                + self._ftl(supplication_optional_template)
            )
        if self.portion == "litany":
            return (
                self._ftl(template)
                + [Line("", "spacer")]
                + kyrie
                + [Line("", "spacer")]
                + pater
                + [Line("", "spacer")]
                + self._ftl(short_ending_template)
            )
        if self.portion == "supplication":
            return self._ftl(supplication_template) + self._ftl(supplication_optional_template)


class GreatLitanyModuleCollection:
    def get_modules(self):
        return (
            GreatLitanyAloneModule(style="traditional"),
            GreatLitanyAloneModule(style="contemporary"),
            GreatLitanyAloneModule(style="traditional", portion="litany"),
            GreatLitanyAloneModule(style="contemporary", portion="litany"),
            GreatLitanyAloneModule(style="traditional", portion="supplication"),
            GreatLitanyAloneModule(style="contemporary", portion="supplication"),
        )


class GreatLitanyView(OfficeAPIView):
    def get(self, request):
        serializer = GenericDailyOfficeSerializer(GreatLitanyModuleCollection())
        return Response(serializer.data)


SETTING_UI_METADATA = {
    "psalter": {
        "ui_category": "Readings",
        "ui_priority": 10,
        "ui_keywords": ["psalms", "cycle", "morning prayer", "evening prayer"],
    },
    "reading_cycle": {
        "ui_category": "Readings",
        "ui_priority": 20,
        "ui_keywords": ["lectionary", "one year", "two year"],
    },
    "reading_length": {
        "ui_category": "Readings",
        "ui_priority": 30,
        "ui_keywords": ["abbreviated", "full readings"],
    },
    "apocrypha_readings": {
        "ui_category": "Readings",
        "ui_priority": 35,
        "ui_keywords": ["apocrypha", "alternate", "deuterocanon", "first lesson"],
    },
    "reading_audio": {
        "ui_category": "Audio",
        "ui_priority": 40,
        "ui_keywords": ["esv", "scripture audio", "player"],
        "ui_help_short": "Controls whether scripture content audio is included.",
    },
    "canticle_rotation": {
        "ui_category": "Prayer",
        "ui_priority": 50,
        "ui_keywords": ["canticles", "seasonal", "traditional"],
    },
    "lectionary": {
        "ui_category": "Calendar",
        "ui_priority": 180,
        "ui_keywords": ["sunday", "holy day", "eucharistic readings"],
    },
    "confession": {
        "ui_category": "Prayer",
        "ui_priority": 190,
        "ui_keywords": ["intro", "exhortation"],
    },
    "absolution": {
        "ui_category": "Prayer",
        "ui_priority": 200,
        "ui_keywords": ["priest", "lay", "deacon"],
    },
    "morning_prayer_invitatory": {
        "ui_category": "Prayer",
        "ui_priority": 210,
        "ui_keywords": ["venite", "jubilate", "pascha nostrum"],
    },
    "reading_headings": {
        "ui_category": "Readings",
        "ui_priority": 220,
        "ui_keywords": ["esv headings", "headings"],
    },
    "reading_verse_numbers": {
        "ui_category": "Readings",
        "ui_priority": 225,
        "ui_keywords": ["verse numbers", "chapter numbers", "verses"],
    },
    "display_language": {
        "ui_category": "Language",
        "ui_priority": 5,
        "ui_keywords": ["language", "chinese", "english", "中文", "简体", "繁體"],
        "ui_help_short": "Choose the display language for prayers and liturgical text.",
    },
    "bible_translation": {
        "ui_category": "Language",
        "ui_priority": 6,
        "ui_keywords": ["bible", "translation", "esv", "kjv", "rsv", "chinese", "和合本", "思高"],
        "ui_help_short": "The Bible translation used for scripture readings.",
    },
    "language_style": {
        "ui_category": "Language",
        "ui_priority": 230,
        "ui_keywords": ["traditional", "contemporary", "our father", "kyrie"],
    },
    "national_holidays": {
        "ui_category": "Calendar",
        "ui_priority": 240,
        "ui_keywords": ["us", "canada", "holiday collects"],
    },
    "suffrages": {
        "ui_category": "Prayer",
        "ui_priority": 250,
        "ui_keywords": ["evening prayer", "set a", "set b"],
    },
    "collects": {
        "ui_category": "Prayer",
        "ui_priority": 260,
        "ui_keywords": ["additional collects", "fixed", "rotating"],
    },
    "pandemic_prayers": {
        "ui_category": "Prayer",
        "ui_priority": 270,
        "ui_keywords": ["pandemic", "special collects"],
    },
    "mp_great_litany": {
        "ui_category": "Litany",
        "ui_priority": 280,
        "ui_keywords": ["morning prayer litany", "wednesday", "friday", "sunday"],
    },
    "ep_great_litany": {
        "ui_category": "Litany",
        "ui_priority": 290,
        "ui_keywords": ["evening prayer litany", "wednesday", "friday", "sunday"],
    },
    "great_litany_ending": {
        "ui_category": "Litany",
        "ui_priority": 295,
        "ui_keywords": ["supplication", "short ending", "litany conclusion"],
    },
    "general_thanksgiving": {
        "ui_category": "Conclusion",
        "ui_priority": 300,
        "ui_keywords": ["thanksgiving"],
    },
    "chrysostom": {
        "ui_category": "Conclusion",
        "ui_priority": 310,
        "ui_keywords": ["group prayer", "st john chrysostom"],
    },
    "grace": {
        "ui_category": "Conclusion",
        "ui_priority": 320,
        "ui_keywords": ["conclusion", "rotating grace"],
    },
    "o_antiphons": {
        "ui_category": "Calendar",
        "ui_priority": 330,
        "ui_keywords": ["advent", "seasonal", "o come o come emmanuel"],
    },
    "family_readings": {
        "ui_category": "Readings",
        "ui_priority": 10,
        "ui_keywords": ["family prayer", "brief", "long"],
    },
    "family_reading_audio": {
        "ui_category": "Audio",
        "ui_priority": 40,
        "ui_keywords": ["family prayer audio", "esv"],
        "ui_help_short": "Controls whether scripture content audio is included.",
    },
    "family_collect": {
        "ui_category": "Prayer",
        "ui_priority": 50,
        "ui_keywords": ["collect", "time of day", "day of week", "day of year"],
    },
    "family-opening-sentence": {
        "ui_category": "Prayer",
        "ui_priority": 190,
        "ui_keywords": ["opening sentence", "seasonal"],
    },
    "family-creed": {
        "ui_category": "Prayer",
        "ui_priority": 200,
        "ui_keywords": ["apostles creed"],
    },
}


class SettingOptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = SettingOption
        fields = (
            "uuid",
            "name",
            "description",
            "value",
            "order",
            "abbreviation",
        )


class SettingSerializer(serializers.ModelSerializer):
    options = SettingOptionSerializer(many=True, source="settingoption_set")
    site_name = serializers.SerializerMethodField()
    setting_type_name = serializers.SerializerMethodField()
    ui_category = serializers.SerializerMethodField()
    ui_priority = serializers.SerializerMethodField()
    ui_keywords = serializers.SerializerMethodField()
    ui_help_short = serializers.SerializerMethodField()

    def get_site_name(self, obj):
        sites = dict(Setting.SETTING_SITES)
        return sites[obj.site]

    def get_setting_type_name(self, obj):
        setting_types = dict(Setting.SETTING_TYPES)
        return setting_types[obj.setting_type]

    def _get_ui_metadata(self, obj):
        return SETTING_UI_METADATA.get(obj.name, {})

    def get_ui_category(self, obj):
        return self._get_ui_metadata(obj).get("ui_category")

    def get_ui_priority(self, obj):
        return self._get_ui_metadata(obj).get("ui_priority")

    def get_ui_keywords(self, obj):
        return self._get_ui_metadata(obj).get("ui_keywords")

    def get_ui_help_short(self, obj):
        return self._get_ui_metadata(obj).get("ui_help_short")

    class Meta:
        model = Setting
        fields = (
            "uuid",
            "name",
            "title",
            "description",
            "site",
            "site_name",
            "setting_type",
            "setting_type_name",
            "order",
            "setting_string_order",
            "ui_category",
            "ui_priority",
            "ui_keywords",
            "ui_help_short",
            "options",
        )


class AvailableSettings(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = SettingSerializer
    queryset = (
        Setting.objects.prefetch_related(
            Prefetch("settingoption_set", queryset=SettingOption.objects.order_by("order"))
        )
        .order_by("site", "setting_type", "order")
        .all()
    )


class SiteMessageViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = SiteMessageSerializer
    queryset = SiteMessage.objects.all()

    def get_queryset(self):
        now = timezone.now()
        queryset = SiteMessage.objects.filter(active=True).filter(
            Q(expiration_date__isnull=True) | Q(expiration_date__gt=now)
        )
        # Apps that predate the What's New sheet don't ask for its entries, and get
        # notices only; the current app asks with ?kinds=notice,whats_new,update.
        kinds = [kind.strip() for kind in (self.request.query_params.get("kinds") or "").split(",") if kind.strip()]
        platform = (self.request.query_params.get("platform") or "").strip().lower()
        if platform not in ("ios", "android"):
            # The website is always the latest version: there's nothing to update.
            kinds = [kind for kind in kinds if kind not in SiteMessage.APP_ONLY_KINDS]
        queryset = queryset.filter(kind__in=kinds or [SiteMessage.KIND_NOTICE])
        if platform == "ios":
            queryset = queryset.filter(show_on_ios=True)
        elif platform == "android":
            queryset = queryset.filter(show_on_android=True)
        elif platform == "web":
            queryset = queryset.filter(show_on_web=True)
        return queryset.order_by("order", "-created")

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        platform = (self.request.query_params.get("platform") or "").strip().lower()
        if platform not in ("ios", "android"):
            return queryset
        # Version rules compare dotted numbers, which the database can't order, and
        # there are only ever a handful of live messages, so filter them here.
        app_version = self.request.query_params.get("app_version") or ""
        return [message for message in queryset if message.matches_app_version(platform, app_version)]


class EmailSignupView(APIView):
    permission_classes = [AllowAny]

    @csrf_exempt
    def post(self, request):
        email = request.data.get("email")
        if not email:
            raise ValidationError("Please provide a valid email address.", 400)
        try:
            client = MailchimpMarketing.Client()
            client.set_config(
                {
                    "api_key": settings.MAILCHIMP_API_KEY,
                    "server": settings.MAILCHIMP_PREFIX,
                }
            )
            ip = get_client_ip(request)
            time_submitted = datetime.datetime.utcnow().isoformat().split(".")[0] + "Z"
            client.lists.set_list_member(
                settings.MAILCHIMP_LIST_ID,
                email,
                {
                    "email_address": email,
                    "skip_merge_validation": True,
                    "status": "subscribed",
                    "ip_signup": ip,
                    "ip_opt": ip,
                    "timestamp_signup": time_submitted,
                    "timestamp_opt": time_submitted,
                },
            )
        except ApiClientError as e:
            try:
                data = json.loads(e.text)
                if "errors" in data.keys():
                    error = "; ".join(["{}: {}".format(error["field"], error["message"]) for error in data["errors"]])
                else:
                    error = data["detail"]
            except Exception as c:
                raise ValidationError("Unknown error. Please reach out to feedback@dailyofice2019.com", 400)
            raise ValidationError(error, 400)
        except Exception as e:
            print(e)
            raise ValidationError("Unknown error. Please reach out to feedback@dailyofice2019.com", 400)
        return Response({"success": True})
