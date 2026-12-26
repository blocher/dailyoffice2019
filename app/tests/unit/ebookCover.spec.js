import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildEpub, officePage } from '@/helpers/ebook';
import { COVER_WIDTH, drawCover, jerusalemCross } from '@/helpers/ebookCover';

const PAGE = officePage(
  {
    office: 'morning_prayer',
    serviceType: 'office',
    label: 'Morning Prayer',
    date: new Date(2026, 11, 21),
  },
  { modules: [] }
);

// The lines of lettering on a season's cover, from the top. jsdom has no
// canvas, so this stands in for one, with every letter 0.75 em wide.
function lettering(season) {
  const lines = [];
  const gradient = { addColorStop() {} };
  const ctx = {
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    fill() {},
    fillRect() {},
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: () => ({ width: 0.75 * ctx.font.match(/(\d+)px/)[1] }),
    fillText(letter, x, y) {
      let line = lines.find((other) => other.y === y);
      if (!line) {
        line = { y, text: '', font: ctx.font, left: x };
        lines.push(line);
      }
      line.text += letter;
      line.right = x + ctx.measureText(letter).width;
    },
  };
  drawCover(ctx, { title: 'Daily Office', season });
  return lines.sort((a, b) => a.y - b.y);
}

describe('e-book cover', () => {
  it.each([
    ['Advent 2026', ['ADVENT', '2026']],
    ['Christmastide 2026–27', ['CHRISTMASTIDE', '2026–27']],
    ['Lent and Holy Week 2027', ['LENT AND', 'HOLY WEEK', '2027']],
    [
      'The Season after Pentecost 2027',
      ['THE SEASON', 'AFTER PENTECOST', '2027'],
    ],
  ])('sets the year of %s on a line of its own', (season, expected) => {
    const [title, ...lines] = lettering(season);
    expect(title.text).toBe('DAILY OFFICE');
    expect(lines.map((line) => line.text)).toEqual(expected);
    // All in one size, centred, within the margins.
    for (const line of lines) {
      expect(line.font).toBe(lines[0].font);
      expect(line.left + line.right).toBeCloseTo(COVER_WIDTH);
      expect(line.left).toBeGreaterThanOrEqual(100);
    }
  });

  it('packages the cover image, its page and the cover metadata', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const files = unzipSync(
      buildEpub({
        title: 'The Daily Office: Advent 2026',
        offices: ['Morning Prayer'],
        pages: [PAGE],
        cover: jpeg,
      })
    );
    expect(files['OEBPS/cover.jpg']).toEqual(jpeg);
    const opf = strFromU8(files['OEBPS/content.opf']);
    expect(opf).toContain(
      'href="cover.jpg" media-type="image/jpeg" properties="cover-image"'
    );
    expect(opf).toContain('<meta name="cover" content="cover-image"/>');
    // The cover comes first in reading order.
    expect(opf.indexOf('<itemref idref="cover"/>')).toBeLessThan(
      opf.indexOf('<itemref idref="title-page"/>')
    );
    expect(strFromU8(files['OEBPS/cover.xhtml'])).toContain(
      '<img src="cover.jpg"'
    );
  });

  it('leaves the cover out when there is none', () => {
    const files = unzipSync(
      buildEpub({ title: 'T', offices: ['Morning Prayer'], pages: [PAGE] })
    );
    expect(files['OEBPS/cover.jpg']).toBeUndefined();
    expect(strFromU8(files['OEBPS/content.opf'])).not.toContain('cover');
  });

  it('keeps the small crosses clear of the great cross', () => {
    const rects = jerusalemCross(0, 0, 100);
    const great = rects.slice(0, 6);
    const small = rects.slice(6);
    expect(small).toHaveLength(8);
    const overlaps = ([ax, ay, aw, ah], [bx, by, bw, bh]) =>
      ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;
    for (const s of small) {
      for (const g of great) expect(overlaps(s, g)).toBe(false);
    }
  });
});
