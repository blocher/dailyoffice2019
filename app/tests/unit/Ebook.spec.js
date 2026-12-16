import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  buildEpub,
  downloadOffices,
  ebookFileName,
  officePage,
  planBook,
  quarterDays,
  quarterName,
  quarterOf,
} from '@/helpers/ebook';

const READING = `<span data-line-id='first_reading_1'></span><div class="passage-content"><p class="chapter-1"><span class="text Isa-59-1"><sup class="versenum">1 </sup>Behold, the <span class="small-caps">Lord</span>'s hand is not shortened&nbsp;&amp; <i>his</i> ear</span></p></div><iframe src="https://www.esv.org/audio-player/Isaiah%2059"></iframe>`;

const OFFICE = {
  calendar_day: {
    primary_feast: 'Thomas the Apostle',
    primary_evening_feast: 'Eve of Christmas',
  },
  modules: [
    {
      name: 'Preces',
      lines: [
        { content: 'The Preces', line_type: 'heading' },
        { content: 'All stand.', line_type: 'rubric' },
        { content: 'O Lord, open our lips;', line_type: 'leader_dialogue' },
        {
          content: 'And our mouth shall proclaim your praise.',
          line_type: 'congregation_dialogue',
        },
        { content: '', line_type: 'spacer' },
        { content: 'audio only', line_type: 'speaker' },
      ],
    },
    {
      name: 'Psalms',
      lines: [
        { content: 'Psalm 134', line_type: 'heading' },
        { content: 'Ecce nunc', line_type: 'subheading' },
        {
          content:
            'Behold now, bless the Lord, all you servants <of> the Lord *',
          line_type: 'leader',
          indented: 'hangingIndent',
          preface: 1,
        },
        {
          content: 'you that by night stand in the house of the Lord.',
          line_type: 'leader',
          indented: 'indent',
        },
        {
          content: 'Lift up your hands in the holy place *',
          line_type: 'congregation',
          indented: 'hangingIndent',
          preface: 2,
          extra_space_before: true,
        },
      ],
    },
    {
      name: 'First Reading',
      lines: [
        { content: 'The First Lesson', line_type: 'heading' },
        { content: 'Isaiah 59', line_type: 'subheading' },
        {
          content:
            '<iframe src="https://www.esv.org/audio-player/Isaiah%2059"></iframe>',
          line_type: 'html',
        },
        { content: READING, line_type: 'html' },
        { content: 'The Word of the Lord.', line_type: 'reader' },
        { content: 'Thanks be to God.', line_type: 'congregation' },
      ],
    },
  ],
};

const MP = {
  key: 'office/morning_prayer',
  serviceType: 'office',
  office: 'morning_prayer',
  label: 'Morning Prayer',
};

function parseXhtml(text) {
  const doc = new window.DOMParser().parseFromString(
    text,
    'application/xhtml+xml'
  );
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc;
}

describe('quarters', () => {
  it('lists every day of a quarter', () => {
    const days = quarterDays(2027, 1);
    expect(days).toHaveLength(90);
    expect(days[0].getDate()).toBe(1);
    expect(days[89].getMonth()).toBe(2);
    expect(days[89].getDate()).toBe(31);
    expect(quarterDays(2028, 1)).toHaveLength(91); // leap year
    expect(quarterDays(2027, 4)).toHaveLength(92);
    expect(quarterName(2027, 2)).toBe('April–June 2027');
    expect(quarterOf(new Date(2026, 11, 16))).toEqual({
      year: 2026,
      quarter: 4,
    });
    expect(ebookFileName(2027, 1)).toBe('Daily Office 2027-Q1.epub');
  });

  it('plans the chosen offices in book order', () => {
    const days = quarterDays(2027, 1).slice(0, 2);
    const plan = planBook(days, [
      'office/evening_prayer',
      'office/morning_prayer',
    ]);
    expect(plan.map((item) => item.office)).toEqual([
      'morning_prayer',
      'evening_prayer',
      'morning_prayer',
      'evening_prayer',
    ]);
  });
});

describe('office pages', () => {
  it('sets an office as well-formed XHTML', () => {
    const page = officePage({ ...MP, date: new Date(2026, 11, 21) }, OFFICE);
    expect(page.href).toBe('text/2026-12-21-office-morning_prayer.xhtml');
    const doc = parseXhtml(page.xhtml);
    expect(doc.querySelector('h1').textContent).toBe('Morning Prayer');
    expect(doc.querySelector('.feast').textContent).toBe('Thomas the Apostle');
    // Versicles name who says them.
    const versicles = doc.querySelectorAll('p.versicle');
    expect(versicles).toHaveLength(2);
    expect(versicles[1].querySelector('.who').textContent).toBe('People');
    // Psalm verses keep their numbers, indents and asterisks.
    const verse = doc.querySelector('p.leader.hanging-indent');
    expect(verse.querySelector('sup').textContent).toBe('1');
    expect(verse.textContent).toContain('<of> the Lord *');
    expect(
      doc.querySelector('p.congregation.space-before strong')
    ).not.toBeNull();
    // Readings keep their markup, without audio players or audio markers.
    expect(doc.querySelector('iframe')).toBeNull();
    expect(doc.querySelector('[data-line-id]')).toBeNull();
    expect(doc.querySelector('.html .small-caps').textContent).toBe('Lord');
    expect(doc.body.textContent).toContain('not shortened & his ear');
    // Audio-only lines are left out.
    expect(doc.body.textContent).not.toContain('audio only');
  });

  it('names the evening feast in the evening offices', () => {
    const page = officePage(
      {
        ...MP,
        key: 'office/evening_prayer',
        office: 'evening_prayer',
        label: 'Evening Prayer',
        date: new Date(2026, 11, 23),
      },
      OFFICE
    );
    expect(page.feast).toBe('Eve of Christmas');
  });
});

describe('the EPUB', () => {
  function book() {
    const pages = [
      officePage({ ...MP, date: new Date(2027, 0, 31) }, OFFICE),
      officePage(
        {
          ...MP,
          office: 'evening_prayer',
          label: 'Evening Prayer',
          date: new Date(2027, 0, 31),
        },
        OFFICE
      ),
      officePage({ ...MP, date: new Date(2027, 1, 1) }, OFFICE),
    ];
    const bytes = buildEpub({
      title: 'The Daily Office: January–March 2027',
      subtitle: 'January–March 2027',
      offices: ['Morning Prayer', 'Evening Prayer'],
      note: 'Made with your settings.',
      pages,
      now: new Date(Date.UTC(2026, 11, 16, 12, 0, 0)),
    });
    return { bytes, pages };
  }

  it('starts with an uncompressed mimetype, as readers require', () => {
    const { bytes } = book();
    // Local file header: signature, then compression method 0 (stored).
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(bytes[8] | (bytes[9] << 8)).toBe(0);
    const name = strFromU8(bytes.slice(30, 38));
    expect(name).toBe('mimetype');
    expect(strFromU8(bytes.slice(38, 58))).toBe('application/epub+zip');
  });

  it('lists every page in the package, spine and contents', () => {
    const { bytes, pages } = book();
    const files = unzipSync(bytes);
    expect(Object.keys(files)[0]).toBe('mimetype');
    const container = strFromU8(files['META-INF/container.xml']);
    expect(container).toContain('OEBPS/content.opf');

    const opf = new window.DOMParser().parseFromString(
      strFromU8(files['OEBPS/content.opf']),
      'application/xml'
    );
    expect(opf.querySelector('parsererror')).toBeNull();
    const hrefs = Array.from(opf.getElementsByTagName('item')).map((item) =>
      item.getAttribute('href')
    );
    for (const page of pages) {
      expect(hrefs).toContain(page.href);
      expect(files[`OEBPS/${page.href}`]).toBeDefined();
      parseXhtml(strFromU8(files[`OEBPS/${page.href}`]));
    }
    expect(opf.getElementsByTagName('itemref')).toHaveLength(pages.length + 2);
    expect(strFromU8(files['OEBPS/content.opf'])).toContain(
      '<meta property="dcterms:modified">2026-12-16T12:00:00Z</meta>'
    );

    // Contents: month, then day (with its feast), then office.
    const nav = parseXhtml(strFromU8(files['OEBPS/nav.xhtml']));
    const months = nav.querySelectorAll('nav > ol > li');
    expect(months).toHaveLength(2);
    expect(months[0].querySelector('a').textContent).toBe('January 2027');
    const day = months[0].querySelector('ol > li');
    expect(day.querySelector('a').textContent).toBe(
      'Sunday, January 31, 2027: Thomas the Apostle'
    );
    expect(day.querySelectorAll('ol > li')).toHaveLength(2);

    const ncx = new window.DOMParser().parseFromString(
      strFromU8(files['OEBPS/toc.ncx']),
      'application/xml'
    );
    expect(ncx.querySelector('parsererror')).toBeNull();
    const points = Array.from(ncx.getElementsByTagName('navPoint'));
    // 2 months, 2 days, 3 offices.
    expect(points).toHaveLength(7);
    // A month, its first day and that day's first office share a play order.
    const orders = points.map((point) => point.getAttribute('playOrder'));
    expect(orders).toEqual(['1', '1', '1', '2', '3', '3', '3']);
    const title = parseXhtml(strFromU8(files['OEBPS/title.xhtml']));
    expect(title.querySelector('a').getAttribute('href')).toBe('nav.xhtml');
    expect(title.querySelector('link').getAttribute('href')).toBe('style.css');
  });
});

describe('downloading', () => {
  it('downloads each office, retrying a failure, and reports progress', async () => {
    vi.useFakeTimers();
    const calls = [];
    let failures = 1;
    const http = {
      get: vi.fn(async (url) => {
        calls.push(url);
        if (url.includes('evening_prayer') && failures > 0) {
          failures -= 1;
          throw new Error('timeout');
        }
        return { data: OFFICE };
      }),
    };
    const plan = planBook(quarterDays(2027, 1).slice(0, 2), [
      'office/morning_prayer',
      'office/evening_prayer',
    ]);
    const progress = [];
    const promise = downloadOffices({
      plan,
      http,
      settings: { bible_translation: 'kjv' },
      render: (item) => item.office,
      onProgress: (done, total) => progress.push(`${done}/${total}`),
    });
    await vi.runAllTimersAsync();
    const results = await promise;
    vi.useRealTimers();
    expect(results).toEqual([
      'morning_prayer',
      'evening_prayer',
      'morning_prayer',
      'evening_prayer',
    ]);
    expect(progress[progress.length - 1]).toBe('4/4');
    expect(calls).toHaveLength(5);
    expect(calls[0]).toContain('bible_translation=kjv');
  });

  it('names the office it could not download', async () => {
    vi.useFakeTimers();
    const http = { get: vi.fn().mockRejectedValue(new Error('offline')) };
    const plan = planBook([new Date(2027, 0, 1)], ['office/compline']);
    const promise = downloadOffices({
      plan,
      http,
      settings: {},
      render: () => null,
    });
    const caught = promise.catch((error) => error);
    await vi.runAllTimersAsync();
    const error = await caught;
    vi.useRealTimers();
    expect(error.message).toBe(
      "Couldn't download Compline for Friday, January 1, 2027."
    );
    expect(http.get).toHaveBeenCalledTimes(3);
  });
});
