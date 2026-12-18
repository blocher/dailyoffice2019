import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildEpub, officePage } from '@/helpers/ebook';
import { jerusalemCross } from '@/helpers/ebookCover';

const PAGE = officePage(
  {
    office: 'morning_prayer',
    serviceType: 'office',
    label: 'Morning Prayer',
    date: new Date(2026, 11, 21),
  },
  { modules: [] }
);

describe('e-book cover', () => {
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
