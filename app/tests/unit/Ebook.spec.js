import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  buildEpub,
  downloadOffices,
  ebookFileName,
  loadSeasons,
  officePage,
  planBook,
  seasonDates,
  seasonsFromDays,
} from '@/helpers/ebook';
import { calendarMonth } from './ebookCalendar';

function daysOf(year, month, count) {
  return Array.from(
    { length: count },
    (_, i) => new Date(year, month - 1, i + 1)
  );
}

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

describe('seasons', () => {
  it('groups calendar days into seasons, with Holy Week in Lent', async () => {
    const days = [
      ...(await calendarMonth(2026, 11)),
      ...(await calendarMonth(2026, 12)),
      ...(await calendarMonth(2027, 1)),
      ...(await calendarMonth(2027, 2)),
      ...(await calendarMonth(2027, 3)),
    ];
    const seasons = seasonsFromDays(days);
    expect(seasons.map((season) => season.title)).toEqual([
      'The Season after Pentecost 2026',
      'Advent 2026',
      'Christmastide 2026–27',
      'Epiphanytide 2027',
      'Lent and Holy Week 2027',
      'Eastertide 2027',
    ]);
    const advent = seasons[1];
    expect(advent.days).toHaveLength(26);
    expect(seasonDates(advent)).toBe('November 29 – December 24, 2026');
    expect(seasonDates(seasons[2])).toBe('December 25, 2026 – January 5, 2027');
    const lent = seasons[4];
    // Ash Wednesday through Holy Saturday.
    expect(seasonDates(lent)).toBe('February 10 – March 27, 2027');
    expect(lent.days).toHaveLength(46);
    expect(ebookFileName(seasons[2])).toBe(
      'Daily Office - Christmastide 2026-27.epub'
    );
  });

  it('finds the current season and the three after it', async () => {
    const fetched = [];
    const fetchMonth = async (year, month) => {
      fetched.push(`${year}-${month}`);
      return calendarMonth(year, month);
    };
    const seasons = await loadSeasons({
      fetchMonth,
      today: new Date(2026, 11, 16),
    });
    expect(seasons.map((season) => season.title)).toEqual([
      'Advent 2026',
      'Christmastide 2026–27',
      'Epiphanytide 2027',
      'Lent and Holy Week 2027',
    ]);
    // Back to November (where Advent began), on to Eastertide.
    expect(fetched).toEqual([
      '2026-12',
      '2026-11',
      '2027-1',
      '2027-2',
      '2027-3',
    ]);
    // The whole season, including the days already past.
    expect(seasons[0].days[0]).toEqual(new Date(2026, 10, 29));
  });

  it('reaches back for a long season', async () => {
    const seasons = await loadSeasons({
      fetchMonth: calendarMonth,
      today: new Date(2027, 6, 1),
    });
    expect(seasons[0].title).toBe('The Season after Pentecost 2027');
    expect(seasonDates(seasons[0])).toBe('May 17 – November 27, 2027');
    expect(seasons.map((season) => season.title).slice(1)).toEqual([
      'Advent 2027',
      'Christmastide 2027–28',
      'Epiphanytide 2028',
    ]);
  });

  it('plans the chosen offices in book order', () => {
    const plan = planBook(daysOf(2027, 1, 2), [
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

  it('keeps the words of a link in a reading, but not the link', () => {
    const html =
      '<p>Lo, the day<sup class="crossreference">(<a href="#cen-NABRE-27459A" title="See cross-reference A">A</a>)</sup> is coming. <a class="bibleref" href="/passage/?search=Mal.4&amp;version=NABRE">Malachi 4</a></p>';
    const page = officePage(
      { ...MP, date: new Date(2027, 0, 1) },
      {
        ...OFFICE,
        modules: [
          {
            name: 'First Reading',
            lines: [{ content: html, line_type: 'html' }],
          },
        ],
      }
    );
    const doc = new window.DOMParser().parseFromString(
      page.xhtml,
      'application/xhtml+xml'
    );
    expect(doc.querySelector('a')).toBeNull();
    expect(doc.querySelector('.html').textContent).toBe(
      'Lo, the day(A) is coming. Malachi 4'
    );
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

  it('keeps the italics in a day name but not the tags', () => {
    const name =
      'Thursday after the Third Sunday in Advent <em>(O Adonai / O Lord of Might)</em>';
    const page = officePage(
      { ...MP, date: new Date(2026, 11, 17) },
      { ...OFFICE, calendar_day: { primary_feast: name } }
    );
    expect(page.feast).toBe(
      'Thursday after the Third Sunday in Advent (O Adonai / O Lord of Might)'
    );
    const feast = parseXhtml(page.xhtml).querySelector('.feast');
    expect(feast.textContent).toBe(page.feast);
    expect(feast.querySelector('em').textContent).toBe(
      '(O Adonai / O Lord of Might)'
    );
    expect(page.xhtml).not.toContain('&lt;em&gt;');

    const files = unzipSync(
      buildEpub({ title: 'T', offices: ['Morning Prayer'], pages: [page] })
    );
    const nav = strFromU8(files['OEBPS/nav.xhtml']);
    expect(nav).toContain(
      'December 17, 2026: Thursday after the Third Sunday in Advent (O Adonai / O Lord of Might)'
    );
    expect(nav).not.toContain('&lt;em');
    expect(strFromU8(files['OEBPS/toc.ncx'])).not.toContain('&lt;em');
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
      title: 'The Daily Office: Epiphanytide 2027',
      subtitle: 'January 6 – February 9, 2027',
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

  it('keeps hanging indents on versicles with drop caps', () => {
    const { bytes } = book();
    const css = strFromU8(unzipSync(bytes)['OEBPS/style.css']);
    expect(css).toContain('p.versicle.drop-cap { margin-left: 5em; text-indent: -5em; }');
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
    const plan = planBook(daysOf(2027, 1, 2), [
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

  it('downloads no more once an office cannot be had', async () => {
    vi.useFakeTimers();
    const http = {
      get: vi.fn(async (url) => {
        await new Promise((resolve) => window.setTimeout(resolve, 100));
        if (url.includes('/2027-1-2?')) throw new Error('Server error');
        return { data: OFFICE };
      }),
    };
    const progress = vi.fn();
    const plan = planBook(daysOf(2027, 1, 200), ['office/morning_prayer']);
    const caught = downloadOffices({
      plan,
      http,
      settings: {},
      render: () => null,
      onProgress: progress,
    }).catch((error) => error);
    // The office is asked for three times, over 3.3 seconds.
    await vi.advanceTimersByTimeAsync(3400);
    expect((await caught).message).toContain(
      "Couldn't download Morning Prayer for Saturday, January 2, 2027."
    );
    const asked = http.get.mock.calls.length;
    const reported = progress.mock.calls.length;
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(asked).toBeLessThan(plan.length);
    expect(http.get).toHaveBeenCalledTimes(asked);
    expect(progress).toHaveBeenCalledTimes(reported);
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

describe('small capitals in the e-book', () => {
  it('sets the psalter’s small-capital LORD as smaller capitals', () => {
    const data = {
      modules: [
        {
          name: 'Psalms',
          lines: [
            {
              content: 'The Lᴏʀᴅ is my shepherd; *',
              line_type: 'congregation',
              preface: '1',
            },
            {
              content: '<p>O Lᴏʀᴅ, hear my prayer</p>',
              line_type: 'html',
            },
          ],
        },
      ],
    };
    const page = officePage({ ...MP, date: new Date(2026, 11, 21) }, data);
    expect(page.xhtml).not.toMatch(/[ᴏʀᴅ]/);
    const doc = parseXhtml(page.xhtml);
    const marks = doc.querySelectorAll('span.sc');
    expect(marks).toHaveLength(2);
    expect(marks[0].textContent).toBe('ORD');
    expect(marks[0].parentNode.textContent).toContain(
      'The LORD is my shepherd'
    );
    expect(doc.body.textContent).toContain('O LORD, hear my prayer');
  });
});
