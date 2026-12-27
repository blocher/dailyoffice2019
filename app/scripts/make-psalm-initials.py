"""Build the painted initials that open the psalms' and canticles' Latin titles.

The initials are cut from the Lewis Psalter (Paris, about 1220-1245), Free
Library of Philadelphia, Lewis E 185, which opens each psalm with a small
scene inside the first letter of its Latin text, and the canticles and litany
that follow the psalms in the same way. The scans are in the public
domain (Public Domain Mark 1.0):
https://openn.library.upenn.edu/Data/0023/html/lewis_e_185.html

About a third of its letters show God the Father as a man, most often as a face
in a cloud. Those are not used. In their places are letters from manuscripts of
the J. Paul Getty Museum ("No Copyright" in its records), nearly all of them
from the same psalm in the Bute Psalter, Ms. 46, about 1285:
https://www.getty.edu/projects/open-content-program/

psalm-initials.json, beside this file, says where each one is. Its keys are
the psalm numbers of the prayer book, the Hebrew letters of Psalm 119's sections
(119 itself is Aleph), or the names of the other texts; "vulgate" is the
psalm's number in the manuscript, and "box" is top, left, bottom, right in pixels of the page's
1800-pixel-high web scan. A letter that runs far up or down the margin (L, and
some of the D's) has an "outline" instead, a list of x, y points around it, and
the page outside it is left clear. An entry with an "image" is one of the museum's, by its number for
the page. Its "outline" is in pixels of the full-size scan, and "size" is how
tall the letter is beside a square one, 1 if it isn't given. Psalms 10 and 115 have none (the Latin text joins
them to the psalms before), nor has 100, whose initial was never painted.
Entries with "left_out" are not made, for the reason given there.

Usage (needs pip install pillow):
    python scripts/make-psalm-initials.py public/painted/psalms [name ...]

The full-size scans are uncompressed TIFFs of 92 MB, so only the rows that
hold each initial are downloaded (about 10 MB each). Files already in the
output folder are kept.
"""

import http.client
import io
import json
import struct
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw

SCANS = "https://openn.library.upenn.edu/Data/0023/lewis_e_185/data/master/9143_{page}.tif"
IMAGES = "https://media.getty.edu/iiif/image/{image}/{left},{top},{width},{height}/max/0/default.jpg"
WEB_HEIGHT = 1800  # the height of the scans that the boxes were measured on
HEIGHT = 320  # pixels; three times the size on the page
TALL_HEIGHT = 640  # for the letter I, a strip of two or three scenes
SHAPED = 1.4  # pixels for each of the web scan's, for a letter with an outline
QUALITY = 80


def read(url, start, length):
    request = urllib.request.Request(url, headers={"Range": f"bytes={start}-{start + length - 1}"})
    with urllib.request.urlopen(request, timeout=90) as response:
        if response.status != 206:
            raise OSError(f"{url}: no partial download")
        data = response.read()
    if len(data) != length:
        raise OSError(f"{url}: {len(data)} bytes, not {length}")
    return data


def layout(url):
    """The scan's width, height and first pixel, from its TIFF header."""
    head = read(url, 0, 4096)
    if head[:4] != b"II*\0":
        raise ValueError(f"{url}: not a little-endian TIFF")
    at = struct.unpack_from("<I", head, 4)[0]
    tags = {}
    for i in range(struct.unpack_from("<H", head, at)[0]):
        tag, kind, count, value = struct.unpack_from("<HHII", head, at + 2 + 12 * i)
        tags[tag] = (count, value & 0xFFFF if kind == 3 and count == 1 else value)
    if tags[259][1] != 1 or tags[277][1] != 3:
        raise ValueError(f"{url}: not uncompressed RGB")
    count, offset = tags[273]
    first = struct.unpack("<I", read(url, offset, 4))[0] if count > 1 else offset
    return tags[256][1], tags[257][1], first


def shape(picture, outline):
    """The picture with everything outside the outline left clear."""
    mask = Image.new("L", picture.size, 0)
    ImageDraw.Draw(mask).polygon(outline, fill=255)
    picture = picture.convert("RGBA")
    picture.putalpha(mask)
    return picture


def download(url, tries=4):
    """A whole picture. The museum's server sometimes stops halfway."""
    for left in reversed(range(tries)):
        try:
            with urllib.request.urlopen(url, timeout=90) as response:
                return Image.open(io.BytesIO(response.read())).convert("RGB")
        except (OSError, http.client.IncompleteRead):
            if not left:
                raise


def museum(entry, left, top, right, bottom):
    """That part of one of the museum's pages."""
    size = {"left": left, "top": top, "width": right - left, "height": bottom - top}
    return download(IMAGES.format(image=entry["image"], **size))


def cut(entry, part):
    """The letter inside the outline, at its size. `part` gets a part of its scan."""
    xs, ys = zip(*entry["outline"])
    left, top = min(xs), min(ys)
    picture = part(entry, left, top, max(xs) + 1, max(ys) + 1)
    picture = shape(picture, [(x - left, y - top) for x, y in entry["outline"]])
    height = round(HEIGHT * entry.get("size", 1))
    return picture.resize((round(picture.width * height / picture.height), height), Image.LANCZOS)


def make(number, entry, folder):
    target = folder / f"{number}.webp"
    if target.exists():
        return
    picture = cut(entry, museum) if "image" in entry else psalter_letter(entry)
    picture.save(target, "WEBP", quality=QUALITY, method=6)
    print(number, picture.size, target.stat().st_size, flush=True)


def psalter_letter(entry):
    """A letter of the Lewis Psalter, by its place on the web scan."""
    url = SCANS.format(page=entry["page"])
    width, height, first = layout(url)
    scale = height / WEB_HEIGHT
    outline = entry.get("outline")
    if outline:
        xs, ys = zip(*outline)
        box = (min(ys), min(xs), max(ys) + 1, max(xs) + 1)
    else:
        box = entry["box"]
    top, left, bottom, right = (round(value * scale) for value in box)
    rows = read(url, first + top * width * 3, (bottom - top) * width * 3)
    picture = Image.frombytes("RGB", (width, bottom - top), rows).crop((left, 0, right, bottom - top))
    if outline:
        picture = shape(picture, [((x + 0.5) * scale - left, (y + 0.5) * scale - top) for x, y in outline])
        size = round(picture.height / scale * SHAPED)
    else:
        size = TALL_HEIGHT if picture.height > 2 * picture.width else HEIGHT
    return picture.resize((round(picture.width * size / picture.height), size), Image.LANCZOS)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    initials = json.loads(Path(__file__).with_name("psalm-initials.json").read_text("utf-8"))
    wanted = sys.argv[2:] or [number for number, entry in initials.items() if "left_out" not in entry]
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(lambda number: make(number, initials[number], folder), wanted))
