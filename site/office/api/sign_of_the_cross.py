"""
The sign of the cross (✠)
=========================
Where it is customary among Anglicans to sign oneself with the cross, the
offices can mark the place with ✠, as many breviaries and office books do.
The mark is shown only when the reader turns on the "Sign of the Cross"
setting; it is off by default.

The places, in contemporary and traditional language:

- the opening versicles: "O Lord, open our lips" (traditionally a small cross
  on the lips) and "O God, make speed to save us";
- Compline's opening: "The Lord Almighty grant us a peaceful night" and
  "Our help is in the Name of the Lord";
- the absolution pronounced by a priest, in either form, and Compline's. The
  form for a lay officiant ("Grant to your faithful people ... pardon and
  peace") is a prayer, not an absolution, so it has none; its words are also
  a Sunday collect;
- the Gospel canticles: the Benedictus, Magnificat and Nunc dimittis, at their
  first words;
- the last verse of the Te Deum ("let us never be put to shame");
- the Apostles' Creed, at "and the life everlasting";
- the blessing at the end: the grace, "May the God of hope", and Compline's
  "The almighty and merciful Lord ... bless us and keep us".

The rules match the English and traditional-language texts. The mark is added
after a line's audio id is worked out, so the office audio is unchanged.
"""

import copy
import re

CROSS = "✠"
SETTING = "sign_of_the_cross"

# Only text that is said: not headings, rubrics, citations or readings.
SPOKEN_LINE_TYPES = {"leader", "congregation", "leader_dialogue", "congregation_dialogue", "reader"}

# Each rule finds the place for the mark: the start of the match.
RULES = [
    # Opening versicles
    re.compile(r"^O Lord, open (?:thou )?our lips"),
    re.compile(r"^O God, make speed to save us"),
    # Compline's opening
    re.compile(r"^The Lord Almighty grant us a peaceful night"),
    re.compile(r"^Our help is in the Name of the Lord"),
    # Absolution
    re.compile(r"^The Almighty and merciful Lord grant you absolution"),
    re.compile(r"He (?:pardons and absolves|pardoneth and absolveth)"),
    re.compile(r"^May almighty God grant us forgiveness"),
    # Gospel canticles
    re.compile(r"^Blessed be the Lord,? (?:the )?God of Israel"),
    re.compile(r"^My soul (?:magnifies|doth magnify) the Lord"),
    re.compile(r"^Lord, now (?:let your servant|lettest thou thy servant)"),
    # The last verse of the Te Deum
    re.compile(r"^(?:let us never be put to shame|Let me never be confounded)"),
    # The Apostles' Creed
    re.compile(r"^and the life everlasting"),
    # Blessings at the end
    re.compile(r"^The grace of our Lord Jesus Christ, and the love of God"),
    re.compile(r"^May the God of hope fill us"),
    re.compile(r"^The almighty and merciful Lord, Father, Son, and Holy Spirit, bless us"),
]


def show_signs_of_the_cross(settings):
    return (settings or {}).get(SETTING, "hide") == "show"


def with_cross(text):
    """`text` with ✠ at its customary place, or None if it has none."""
    if not isinstance(text, str) or CROSS in text:
        return None
    for rule in RULES:
        match = rule.search(text)
        if match:
            return f"{text[: match.start()]}{CROSS} {text[match.start():]}"
    return None


def add_signs_of_the_cross(lines):
    """Copies of `lines`, with ✠ added to the spoken lines that take it."""
    marked = []
    for line in lines:
        if isinstance(line, dict) and str(line.get("line_type", "")).strip() in SPOKEN_LINE_TYPES:
            text = with_cross(line.get("content"))
            if text is not None:
                line = copy.copy(line)
                line["content"] = text
        marked.append(line)
    return marked
