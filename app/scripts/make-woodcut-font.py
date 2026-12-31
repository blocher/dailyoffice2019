"""Build the woodcut initials that open each psalm when drop caps are on.

The letters are traced from Henry Shaw, Alphabets, Numerals & Devices of the
Middle Ages (London: Pickering, 1843), the plate "From Wood Cuts" (early
sixteenth century): 26 initials, a white letter among flowers on a black
ground, like the initials that open the psalms in the St. Bernard Breviary.
The book and the woodcuts are in the public domain; the scan is the Getty
Research Institute's, on the Internet Archive:
https://archive.org/download/alphabetsnumeral00shaw/page/n14.jpg

Usage (needs pip install fonttools brotli numpy scipy pillow potracer):
    python3 scripts/make-woodcut-font.py n14.jpg public/assets/fonts/ShawWoodcut.woff2

The plate's criblé ground (white dots cut into the black) is filled solid:
the dots blur at the size of a drop cap, and the font is half the size. The
ink is the glyph and the letter is the paper showing through, so the CSS
color paints the block. Each glyph is a box from the baseline to the cap
height, so initial-letter sets it like a capital. A-Z and a-z both map to
the initials. A .woff and a .ttf copy are written beside the .woff2; the
e-book embeds the .ttf.
"""
import string
import sys

import numpy as np
import potrace
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

source, output = sys.argv[1], sys.argv[2]

FAMILY = "Shaw Woodcut"
UPM = 1000
CAP = 700  # the box's height: baseline to cap height
SCALE = 4  # trace at 4x the scan, for smooth curves
BOX_W, BOX_H = 268, 289  # the boxes' median size in the scan, in pixels
PAD = 3  # scan pixels kept around each box, so its rule is whole
BORDER = 11  # scan pixels of solid border, over the rule and the gap inside it
DOT = 90  # paper specks smaller than this (scan pixels) are criblé dots

gray = Image.open(source).convert("L")


def find_boxes():
    """The 26 boxes, in the plate's order: A-E, F-J, K-O, P-T, U-X, Y Z."""
    ink = np.asarray(gray) < 128
    blob = ndi.binary_fill_holes(ndi.binary_closing(ink, structure=np.ones((15, 15))))
    labels, _ = ndi.label(blob)
    boxes = []
    for rows, cols in ndi.find_objects(labels):
        if 150 < rows.stop - rows.start < 400 and 150 < cols.stop - cols.start < 400:
            boxes.append((rows.start, cols.start, rows.stop, cols.stop))
    if len(boxes) != 26:
        raise SystemExit(f"found {len(boxes)} boxes, not 26")
    return sorted(boxes, key=lambda box: (round(box[0] / 100), box[1]))


def fill_small(ink, limit, inside=None):
    """Fill the pieces of paper smaller than limit, or lying wholly inside."""
    paper = ~ink
    labels, count = ndi.label(paper)
    fill = np.zeros(count + 1, bool)
    if limit:
        fill[1:] = ndi.sum(paper, labels, range(1, count + 1)) < limit
    if inside is not None:
        fill[1:] |= ndi.sum(paper & ~inside, labels, range(1, count + 1)) == 0
    # The paper around the box touches the bitmap's edge; never fill it.
    fill[np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))] = False
    return ink | fill[labels]


def letter(box):
    """The box as a bitmap at SCALE, True where there is ink."""
    top, left, bottom, right = box
    crop = gray.crop((left - PAD, top - PAD, right + PAD, bottom + PAD))
    # Every box to one size (the scan's differ by a few pixels).
    size = ((BOX_W + 2 * PAD) * SCALE, (BOX_H + 2 * PAD) * SCALE)
    ink = np.asarray(crop.resize(size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))) < 140
    # One clean border for every letter: in the scan some boxes keep a thin
    # rule with a white gap inside it, and in others the gap has closed up.
    o, b = PAD * SCALE, BORDER * SCALE
    ink[:o], ink[-o:], ink[:, :o], ink[:, -o:] = False, False, False, False
    ink[o:-o, o : o + b] = ink[o:-o, -o - b : -o] = True
    ink[o : o + b, o:-o] = ink[-o - b : -o, o:-o] = True
    # Fill the criblé dots, and what is left of the gap along the border.
    near_border = np.ones_like(ink)
    m = o + b + 4 * SCALE
    near_border[m:-m, m:-m] = False
    ink = fill_small(ink, DOT * SCALE * SCALE, inside=near_border)
    # Smooth the ground where the dots met the letter's outline.
    ink |= ndi.binary_closing(ink, structure=np.ones((5, 5)), iterations=2)
    ink |= ndi.binary_opening(ink, structure=np.ones((3, 3)))
    return ink


def draw(ink, pen):
    """Trace the ink and draw it with the box from (0, 0) to (width, CAP)."""
    k = CAP / (BOX_H * SCALE)
    o = PAD * SCALE
    height = ink.shape[0]

    def point(p):
        return (round((p.x - o) * k), round((height - o - p.y) * k))

    # potracer traces the pixels below its black level (False) as ink. Its
    # outer contours run clockwise once y points up, as TrueType wants.
    for curve in potrace.Bitmap(~ink).trace(turdsize=4 * SCALE, alphamax=1.0, opticurve=True, opttolerance=0.2):
        pen.moveTo(point(curve.start_point))
        for segment in curve.segments:
            if segment.is_corner:
                pen.lineTo(point(segment.c))
                pen.lineTo(point(segment.end_point))
            else:
                pen.curveTo(point(segment.c1), point(segment.c2), point(segment.end_point))
        pen.closePath()


advance = round(BOX_W * CAP / BOX_H)
glyph_order = [".notdef", "space"] + [f"{c}.woodcut" for c in string.ascii_uppercase]
glyphs = {".notdef": TTGlyphPen(None).glyph(), "space": TTGlyphPen(None).glyph()}
for c, box in zip(string.ascii_uppercase, find_boxes()):
    pen = TTGlyphPen(None)
    draw(letter(box), Cu2QuPen(pen, max_err=1.0))
    glyphs[f"{c}.woodcut"] = pen.glyph()
    print(c, end=" ", flush=True)
print()

cmap = {32: "space"}
for c in string.ascii_uppercase:
    cmap[ord(c)] = cmap[ord(c.lower())] = f"{c}.woodcut"
metrics = {name: (advance, 0) for name in glyph_order}
metrics["space"] = (250, 0)

fb = FontBuilder(UPM, isTTF=True)
fb.setupGlyphOrder(glyph_order)
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=800, descent=-200)
fb.setupNameTable(
    {
        "familyName": FAMILY,
        "styleName": "Regular",
        "psName": "ShawWoodcut-Regular",
        "copyright": "Traced from Henry Shaw, Alphabets, Numerals & Devices of the Middle Ages "
        "(1843), plate 'From Wood Cuts' (early 16th century). Public domain.",
        "licenseDescription": "Public domain (CC0 1.0).",
    }
)
fb.setupOS2(
    sTypoAscender=800,
    sTypoDescender=-200,
    sTypoLineGap=0,
    usWinAscent=800,
    usWinDescent=200,
    sCapHeight=CAP,
    sxHeight=480,
    achVendID="NONE",
)
fb.setupPost()
stem = output[: -len(".woff2")]
fb.save(stem + ".ttf")
font = TTFont(stem + ".ttf")
for flavor in ("woff2", "woff"):
    font.flavor = flavor
    font.save(f"{stem}.{flavor}")
print(output)
