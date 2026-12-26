/*
  E-book cover
  ============
  A red cloth binding stamped in gold, after the Prayer Book's: a Jerusalem
  cross (a slender cross potent with a small cross in each quarter) in the
  middle of the board, the title above it and the season below, in white
  capitals large enough to read in a library thumbnail. Drawn on a canvas and
  saved as a JPEG, since Kindle takes no SVG covers. 1600 × 2560 is the
  size Amazon asks for.
*/

export const COVER_WIDTH = 1600;
export const COVER_HEIGHT = 2560;

const RED = '#c4212b';
const RED_DARK = '#a3171f';
const GOLD_LIGHT = '#f1d48a';
const GOLD = '#c9a24a';
const GOLD_DARK = '#94712a';
const WHITE = '#ffffff';
const SERIF = "Georgia, 'Times New Roman', Times, serif";

/*
  The Jerusalem cross as rectangles [x, y, width, height] in a square of
  side `size` centred on (cx, cy): the four arms of the cross potent, the
  bar across each arm's end, and the four small Greek crosses.
*/
export function jerusalemCross(cx, cy, size) {
  const s = size;
  const arm = 0.07 * s; // width of the great cross's arms
  const reach = 0.5 * s; // centre to the outer edge of a bar
  const bar = 0.17 * s; // length of the bar across each end
  const barWidth = 0.045 * s;
  const small = 0.22 * s; // span of a small cross
  const smallArm = 0.04 * s;
  const offset = 0.26 * s; // centre to a small cross's centre
  const rects = [
    // The upright and the beam.
    [cx - arm / 2, cy - reach, arm, 2 * reach],
    [cx - reach, cy - arm / 2, 2 * reach, arm],
    // The bars that make it potent.
    [cx - bar / 2, cy - reach, bar, barWidth],
    [cx - bar / 2, cy + reach - barWidth, bar, barWidth],
    [cx - reach, cy - bar / 2, barWidth, bar],
    [cx + reach - barWidth, cy - bar / 2, barWidth, bar],
  ];
  for (const [dx, dy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const x = cx + dx * offset;
    const y = cy + dy * offset;
    rects.push(
      [x - smallArm / 2, y - small / 2, smallArm, small],
      [x - small / 2, y - smallArm / 2, small, smallArm]
    );
  }
  return rects;
}

function goldFill(ctx, x0, y0, x1, y1) {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
  gradient.addColorStop(0, GOLD_LIGHT);
  gradient.addColorStop(0.45, GOLD);
  gradient.addColorStop(1, GOLD_DARK);
  return gradient;
}

/*
  The lines a season's title is set in: its name, broken near the middle if it
  is a long one ("The Season / after Pentecost"), and under it the year, or
  years ("2026–27"). All on one line they'd have to be much smaller.
*/
function seasonLines(season) {
  const [, name, years] = season.match(/^(.+) (\d{4}\S*)$/) || [];
  if (!name) return [season];
  const space = name.length > 15 ? name.lastIndexOf(' ', name.length / 2) : -1;
  return space < 0
    ? [name, years]
    : [name.slice(0, space), name.slice(space + 1), years];
}

// Lines of letter-spaced capitals, centred, the first on the baseline `y`, all
// shrunk alike until the longest fits `maxWidth`.
function spacedText(
  ctx,
  lines,
  cx,
  y,
  { size, spacing, maxWidth, weight = 'normal', leading = 1.35 }
) {
  let px = size;
  let rows;
  for (;;) {
    ctx.font = `${weight} ${px}px ${SERIF}`;
    const gap = spacing * px;
    rows = lines.map((line) => {
      const chars = Array.from(line);
      const widths = chars.map((ch) => ctx.measureText(ch).width);
      const total =
        widths.reduce((sum, w) => sum + w, 0) + gap * (widths.length - 1);
      return { chars, widths, total };
    });
    if (rows.every((row) => row.total <= maxWidth) || px <= size * 0.4) break;
    px = Math.floor(px * 0.94);
  }
  const gap = spacing * px;
  rows.forEach(({ chars, widths, total }, index) => {
    let x = cx - total / 2;
    chars.forEach((ch, i) => {
      ctx.fillText(ch, x, y + index * leading * px);
      x += widths[i] + gap;
    });
  });
}

/** Draw the cover onto a 2D context of COVER_WIDTH × COVER_HEIGHT. */
export function drawCover(ctx, { title = 'Daily Office', season = '' } = {}) {
  const W = COVER_WIDTH;
  const H = COVER_HEIGHT;

  // Cloth: red, a little darker toward the edges.
  const cloth = ctx.createRadialGradient(
    W / 2,
    H * 0.45,
    W * 0.1,
    W / 2,
    H * 0.5,
    H * 0.75
  );
  cloth.addColorStop(0, RED);
  cloth.addColorStop(1, RED_DARK);
  ctx.fillStyle = cloth;
  ctx.fillRect(0, 0, W, H);

  ctx.textBaseline = 'alphabetic';

  // White lettering with a faint shadow, to stand out from the red.
  const lettering = () => {
    ctx.fillStyle = WHITE;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
  };

  // Title above the cross.
  ctx.save();
  lettering();
  spacedText(ctx, [title.toUpperCase()], W / 2, 800, {
    size: 220,
    spacing: 0.08,
    maxWidth: W - 200,
    weight: 'bold',
  });
  ctx.restore();

  // The cross, with a soft shadow so it reads as stamped.
  const size = 520;
  const cy = H * 0.5;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = goldFill(
    ctx,
    W / 2 - size / 2,
    cy - size / 2,
    W / 2 + size / 2,
    cy + size / 2
  );
  // One path, filled once, so the overlapping bars cast a single shadow.
  ctx.beginPath();
  for (const [x, y, w, h] of jerusalemCross(W / 2, cy, size)) {
    ctx.rect(x, y, w, h);
  }
  ctx.fill('nonzero');
  ctx.restore();

  // Season and year below it.
  ctx.save();
  lettering();
  spacedText(ctx, seasonLines(season.toUpperCase()), W / 2, H - 700, {
    size: 150,
    spacing: 0.08,
    maxWidth: W - 200,
    weight: 'bold',
  });
  ctx.restore();
}

/**
  The cover as JPEG bytes, or null where there is no canvas to draw on
  (as in tests).
*/
export async function coverImage({ title, season } = {}) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = COVER_WIDTH;
  canvas.height = COVER_HEIGHT;
  let ctx;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx || typeof canvas.toBlob !== 'function') return null;
  drawCover(ctx, { title, season });
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.9)
  );
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}
