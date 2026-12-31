"""Shared Line class and file_to_lines utility.

Extracted to break circular imports between office.api.views, office.api.views.index, and psalter.utils.
"""

import copy
import csv
import os
from distutils.util import strtobool

from office.api.translations import get_csv_suffix, is_chinese


class Line(dict):
    def __init__(
        self,
        content,
        line_type="congregation",
        indented=False,
        preface=None,
        extra_space_before=False,
        audio_heading_content=None,
        silence_before=None,
        silence_after=None,
        *args,
        **kwargs,
    ):
        # silence_before/silence_after are audio-only: extra seconds of silence
        # (decimals allowed) inserted around this item in the generated office
        # audio. They never affect the visual output.
        super().__init__(
            content=content,
            line_type=line_type,
            indented=indented,
            preface=preface,
            extra_space_before=extra_space_before,
            audio_heading_content=audio_heading_content,
            silence_before=silence_before,
            silence_after=silence_after,
            *args,
            **kwargs,
        )


# Lines that are said or sung, as opposed to headings, rubrics and dialogue.
DROP_CAP_LINE_TYPES = ("leader", "congregation", "reader")
DIALOGUE_LINE_TYPES = ("leader_dialogue", "congregation_dialogue")


def drop_cap(lines, dialogue=False):
    """Flag the first spoken line of a text (a canticle, creed, collect, ...) to open with a drop cap.

    Only the flag is added; the app shows the initial when the reader has chosen drop caps.
    With dialogue=True a versicle can open the text too (the preces, suffrages, a dismissal).
    """
    line_types = DROP_CAP_LINE_TYPES + (DIALOGUE_LINE_TYPES if dialogue else ())
    lines = list(lines)
    for index, line in enumerate(lines):
        if (
            isinstance(line, dict)
            # Text files pad their columns; lines are stripped later, in Module.strip_line.
            and str(line.get("line_type") or "congregation").strip() in line_types
            and str(line.get("content") or "").strip()
        ):
            flagged = copy.copy(line)
            flagged["drop_cap"] = True
            lines[index] = flagged
            break
    return lines


def file_to_lines(filename, language="english"):
    def process_row(row):
        result = {"content": row[0]}
        if len(row) > 1 and row[1]:
            result["line_type"] = row[1]
        result["indented"] = False
        if len(row) > 2:
            if row[2].lower() == "true":
                result["indented"] = "indent"
            else:
                result["indented"] = row[2]

        if len(row) > 3:
            if not row[3]:
                result["extra_space_before"] = False
            else:
                result["extra_space_before"] = bool(strtobool(row[3].lower()))
        # Optional audio-only silence padding (seconds, decimals allowed):
        # column 5 = silence_before, column 6 = silence_after.
        if len(row) > 4 and row[4].strip():
            try:
                result["silence_before"] = float(row[4])
            except ValueError:
                pass
        if len(row) > 5 and row[5].strip():
            try:
                result["silence_after"] = float(row[5])
            except ValueError:
                pass
        return result

    base_filename = filename.replace(".csv", "")
    suffix = get_csv_suffix(language)
    dir_path = os.path.join(os.path.dirname(os.path.realpath(__file__)), "texts")

    # Build list of filenames to try, in priority order
    candidates = []
    if suffix:
        candidates.append("{}{}.csv".format(base_filename, suffix))
        if is_chinese(language) and "_traditional" in base_filename:
            stripped = base_filename.replace("_traditional", "")
            candidates.append("{}{}.csv".format(stripped, suffix))
    candidates.append("{}.csv".format(base_filename))

    for try_filename in candidates:
        filepath = os.path.join(dir_path, try_filename)
        if os.path.exists(filepath):
            with open(filepath, encoding="utf-8") as csvfile:
                reader = csv.reader(
                    csvfile, quotechar='"', delimiter=",", quoting=csv.QUOTE_ALL, skipinitialspace=True
                )
                return [Line(**process_row(row)) for row in reader]
