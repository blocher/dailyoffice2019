"""Build the painted initials that open the psalms' and canticles' Latin titles.

The initials are cut from the Lewis Psalter (Paris, about 1220-1245), Free
Library of Philadelphia, Lewis E 185, which opens each psalm with a small
scene inside the first letter of its Latin text, and the canticles and litany
that follow the psalms in the same way. The scans are in the public
domain (Public Domain Mark 1.0):
https://openn.library.upenn.edu/Data/0023/html/lewis_e_185.html

psalm-initials.json, beside this file, says where each one is. Its keys are
the psalm numbers of the prayer book, or the names of the other texts; "vulgate" is the psalm's number in the
manuscript, and "box" is top, left, bottom, right in pixels of the page's
1800-pixel-high web scan. Psalms 10 and 115 have none (the Latin text joins
them to the psalms before), nor has 100, whose initial was never painted.
Entries with "left_out" are not made, for the reason given there.

Usage (needs pip install pillow):
    python scripts/make-psalm-initials.py public/psalm-initials [name ...]

The full-size scans are uncompressed TIFFs of 92 MB, so only the rows that
hold each initial are downloaded (about 10 MB each). Files already in the
output folder are kept.
"""

import json
import struct
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

SCANS = "https://openn.library.upenn.edu/Data/0023/lewis_e_185/data/master/9143_{page}.tif"
WEB_HEIGHT = 1800  # the height of the scans that the boxes were measured on
HEIGHT = 320  # pixels; three times the size on the page
TALL_HEIGHT = 640  # for the letter I, a strip of two or three scenes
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


def make(number, entry, folder):
    target = folder / f"{number}.webp"
    if target.exists():
        return
    url = SCANS.format(page=entry["page"])
    width, height, first = layout(url)
    scale = height / WEB_HEIGHT
    top, left, bottom, right = (round(value * scale) for value in entry["box"])
    rows = read(url, first + top * width * 3, (bottom - top) * width * 3)
    picture = Image.frombytes("RGB", (width, bottom - top), rows).crop((left, 0, right, bottom - top))
    tall = picture.height > 2 * picture.width
    size = TALL_HEIGHT if tall else HEIGHT
    picture = picture.resize((round(picture.width * size / picture.height), size), Image.LANCZOS)
    picture.save(target, "WEBP", quality=QUALITY, method=6)
    print(number, picture.size, target.stat().st_size, flush=True)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    initials = json.loads(Path(__file__).with_name("psalm-initials.json").read_text("utf-8"))
    wanted = sys.argv[2:] or [number for number, entry in initials.items() if "left_out" not in entry]
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(lambda number: make(number, initials[number], folder), wanted))
