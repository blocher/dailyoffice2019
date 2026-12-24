/*
  E-books
  =======
  Makes an EPUB of a season of the church year (Advent, Christmastide,
  Epiphanytide, Lent and Holy Week, Eastertide, the Season after Pentecost),
  with the reader's own settings, for an e-reader such as a Kindle (Send to
  Kindle takes EPUB). The app downloads each office from the API as the office
  page does, sets its lines as XHTML much as OfficeLines.vue draws them, and
  zips the book with fflate.

  The seasons come from the calendar API (a day's season.name), a month at a
  time, so their dates are the calendar's own. Holy Week goes with Lent.

  A day of the four daily offices comes to roughly 100–150 KB of text, so
  even the Season after Pentecost (up to about 28 weeks) of all four makes a
  book of several MB: well within Send to Kindle's limits (50 MB by email or
  the app, 200 MB on the web).

  Each office of each day is its own file, so no file is too large for an
  e-reader, and the contents list goes month, then day, then office.
*/
import DOMPurify from 'dompurify';
import { strToU8, zipSync } from 'fflate';
import { officeUrl } from '@/offline/urls';

const XHTML = 'http://www.w3.org/1999/xhtml';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const EPUB_NS = 'http://www.idpf.org/2007/ops';

export const OFFICE_CHOICES = [
  {
    key: 'office/morning_prayer',
    serviceType: 'office',
    office: 'morning_prayer',
    label: 'Morning Prayer',
    group: 'Daily Office',
  },
  {
    key: 'office/midday_prayer',
    serviceType: 'office',
    office: 'midday_prayer',
    label: 'Midday Prayer',
    group: 'Daily Office',
  },
  {
    key: 'office/evening_prayer',
    serviceType: 'office',
    office: 'evening_prayer',
    label: 'Evening Prayer',
    group: 'Daily Office',
  },
  {
    key: 'office/compline',
    serviceType: 'office',
    office: 'compline',
    label: 'Compline',
    group: 'Daily Office',
  },
  {
    key: 'family/morning_prayer',
    serviceType: 'family',
    office: 'morning_prayer',
    label: 'Family Prayer in the Morning',
    group: 'Family Prayer',
  },
  {
    key: 'family/midday_prayer',
    serviceType: 'family',
    office: 'midday_prayer',
    label: 'Family Prayer at Midday',
    group: 'Family Prayer',
  },
  {
    key: 'family/early_evening_prayer',
    serviceType: 'family',
    office: 'early_evening_prayer',
    label: 'Family Prayer in the Early Evening',
    group: 'Family Prayer',
  },
  {
    key: 'family/close_of_day_prayer',
    serviceType: 'family',
    office: 'close_of_day_prayer',
    label: 'Family Prayer at the Close of Day',
    group: 'Family Prayer',
  },
];

const EVENING_OFFICES = [
  'evening_prayer',
  'compline',
  'early_evening_prayer',
  'close_of_day_prayer',
];

const LANGUAGE_CODES = {
  english: 'en',
  spanish: 'es',
  'chinese-simplified': 'zh-Hans',
  'chinese-traditional': 'zh-Hant',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/* ---------------------------------------------------------------- dates */

// The calendar's season names, as the e-book names them.
const SEASON_TITLES = {
  Advent: 'Advent',
  Christmastide: 'Christmastide',
  Epiphanytide: 'Epiphanytide',
  Lent: 'Lent and Holy Week',
  'Holy Week': 'Lent and Holy Week',
  Eastertide: 'Eastertide',
  'Season After Pentecost': 'the Season after Pentecost',
};

function seasonKey(name) {
  // Holy Week ends Lent: one book.
  return name === 'Holy Week' ? 'Lent' : name;
}

function parseIsoDate(value) {
  const [year, month, day] = String(value).split('-').map(Number);
  return new Date(year, month - 1, day);
}

/*
  Group calendar days (the calendar API's { date, season: { name } }) into
  seasons, in date order. Each season has its days, first and last dates, a
  title ("Advent 2026", "Christmastide 2026–27") and a key.
*/
export function seasonsFromDays(calendarDays) {
  const days = [...(calendarDays || [])]
    .filter((day) => day?.date && day.season?.name)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const seasons = [];
  for (const day of days) {
    const date = parseIsoDate(day.date);
    const key = seasonKey(day.season.name);
    let season = seasons[seasons.length - 1];
    const previous = season?.days[season.days.length - 1];
    const consecutive =
      previous && date.getTime() - previous.getTime() < 36 * 3600 * 1000;
    if (!season || season.key !== key || !consecutive) {
      season = { key, name: day.season.name, days: [] };
      seasons.push(season);
    }
    season.days.push(date);
  }
  return seasons.map((season) => {
    const first = season.days[0];
    const last = season.days[season.days.length - 1];
    const years =
      first.getFullYear() === last.getFullYear()
        ? `${first.getFullYear()}`
        : `${first.getFullYear()}–${String(last.getFullYear()).slice(2)}`;
    const name = SEASON_TITLES[season.key] || season.key;
    return {
      ...season,
      first,
      last,
      id: `${season.key}-${isoDate(first)}`,
      title: `${name.charAt(0).toUpperCase()}${name.slice(1)} ${years}`,
    };
  });
}

function addMonths({ year, month }, count) {
  const index = year * 12 + (month - 1) + count;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/*
  The season today is in, and the ones after it: `count` in all, each
  complete. Fetches calendar months (fetchMonth(year, month) → days) back to
  the start of the current season and on until enough seasons have ended.
*/
export async function loadSeasons({
  fetchMonth,
  today = new Date(),
  count = 4,
  maxBack = 8,
  maxAhead = 14,
}) {
  const todayIso = isoDate(today);
  const thisMonth = { year: today.getFullYear(), month: today.getMonth() + 1 };
  const days = [];
  let earliest = thisMonth;
  let latest = thisMonth;
  days.push(...(await fetchMonth(thisMonth.year, thisMonth.month)));

  const current = (seasons) =>
    seasons.findIndex((season) =>
      season.days.some((date) => isoDate(date) === todayIso)
    );

  // Back to the day before the current season began.
  for (let back = 0; back < maxBack; back += 1) {
    const seasons = seasonsFromDays(days);
    if (current(seasons) > 0) break;
    earliest = addMonths(earliest, -1);
    days.push(...(await fetchMonth(earliest.year, earliest.month)));
  }
  // On until `count` seasons from today's have ended (the next one began).
  for (let ahead = 0; ahead < maxAhead; ahead += 1) {
    const seasons = seasonsFromDays(days);
    const index = current(seasons);
    if (index >= 0 && seasons.length - 1 - index >= count) break;
    latest = addMonths(latest, 1);
    days.push(...(await fetchMonth(latest.year, latest.month)));
  }
  const seasons = seasonsFromDays(days);
  const index = current(seasons);
  if (index < 0) return [];
  // The last season listed may not have ended yet in what was fetched.
  return seasons.slice(index, Math.min(index + count, seasons.length - 1));
}

/** "November 29 – December 24, 2026" */
export function seasonDates(season) {
  const short = { month: 'long', day: 'numeric' };
  const first = season.first.toLocaleDateString('en-US', short);
  const last = season.last.toLocaleDateString('en-US', {
    ...short,
    year: 'numeric',
  });
  const firstYear =
    season.first.getFullYear() === season.last.getFullYear()
      ? ''
      : `, ${season.first.getFullYear()}`;
  return `${first}${firstYear} – ${last}`;
}

function longDate(date) {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function isoDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/* ------------------------------------------------------------- download */

/** The offices to download for these days and choices, in book order. */
export function planBook(days, choiceKeys) {
  const chosen = OFFICE_CHOICES.filter((c) => choiceKeys.includes(c.key));
  return days.flatMap((date) => chosen.map((choice) => ({ ...choice, date })));
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      window.clearTimeout(timer);
      reject(new window.DOMException('Cancelled', 'AbortError'));
    });
  });
}

/*
  Download every office in the plan, a few at a time, retrying a failed one
  twice. If it still fails, there is no book, so no more are downloaded.
  `render(item, data)` turns each answer into what the book keeps, so a
  season's worth of API answers is never all in memory at once.
*/
export async function downloadOffices({
  plan,
  http,
  settings,
  extraCollects,
  render,
  onProgress = () => {},
  signal,
  concurrency = 4,
}) {
  const results = new Array(plan.length);
  let next = 0;
  let done = 0;
  let failed = false;

  async function fetchOne(item) {
    const url = officeUrl({
      serviceType: item.serviceType,
      office: item.office,
      date: item.date,
      settings,
      extraCollects,
    });
    for (let attempt = 0; ; attempt += 1) {
      try {
        const response = await http.get(url, { signal });
        return response.data;
      } catch (error) {
        if (signal?.aborted || failed || attempt >= 2) throw error;
        await wait(1000 * (attempt + 1), signal);
      }
    }
  }

  async function worker() {
    while (next < plan.length && !failed) {
      if (signal?.aborted) {
        throw new window.DOMException('Cancelled', 'AbortError');
      }
      const index = next;
      next += 1;
      const item = plan[index];
      let data;
      try {
        data = await fetchOne(item);
      } catch (error) {
        if (signal?.aborted) throw error;
        failed = true;
        const failure = new Error(
          `Couldn't download ${item.label} for ${longDate(item.date)}.`
        );
        failure.cause = error;
        throw failure;
      }
      if (failed) return;
      results[index] = render(item, data);
      done += 1;
      onProgress(done, plan.length);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, plan.length) }, worker)
  );
  return results;
}

/* ---------------------------------------------------------------- XHTML */

function newDocument(title, lang, stylesheet = '../style.css') {
  const doc = document.implementation.createDocument(XHTML, 'html', null);
  const html = doc.documentElement;
  html.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:epub', EPUB_NS);
  html.setAttribute('lang', lang);
  html.setAttributeNS(XML_NS, 'xml:lang', lang);
  const head = doc.createElementNS(XHTML, 'head');
  const meta = doc.createElementNS(XHTML, 'meta');
  meta.setAttribute('charset', 'utf-8');
  const titleEl = doc.createElementNS(XHTML, 'title');
  titleEl.textContent = title;
  const css = doc.createElementNS(XHTML, 'link');
  css.setAttribute('rel', 'stylesheet');
  css.setAttribute('type', 'text/css');
  css.setAttribute('href', stylesheet);
  head.append(meta, titleEl, css);
  const body = doc.createElementNS(XHTML, 'body');
  html.append(head, body);
  return { doc, body };
}

/*
  The psalter prints LORD as "Lᴏʀᴅ" with Unicode small-capital letters. Many
  e-reader fonts lack those phonetic characters, or set them at the wrong size
  and height, so the book prints them as capitals in a smaller size instead.
*/
const SMALL_CAPITALS = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ';
const CAPITALS = 'ABCDEFGHIJKLMNOPQRSTUVWYZ';
const SMALL_CAPITAL_RUN = new RegExp(`[${SMALL_CAPITALS}]+`, 'g');

function smallCapitalsToCapitals(run) {
  return Array.from(run, (c) => CAPITALS[SMALL_CAPITALS.indexOf(c)]).join('');
}

function setSmallCapitals(doc, root) {
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes = [];
  while (walker.nextNode()) {
    SMALL_CAPITAL_RUN.lastIndex = 0;
    if (SMALL_CAPITAL_RUN.test(walker.currentNode.data)) {
      nodes.push(walker.currentNode);
    }
  }
  for (const node of nodes) {
    const parts = node.data.split(new RegExp(`([${SMALL_CAPITALS}]+)`));
    const replacement = doc.createDocumentFragment();
    parts.forEach((part, i) => {
      if (!part) return;
      if (i % 2) {
        replacement.append(
          el(doc, 'span', {
            className: 'sc',
            text: smallCapitalsToCapitals(part),
          })
        );
      } else {
        replacement.append(doc.createTextNode(part));
      }
    });
    node.replaceWith(replacement);
  }
}

function serialize(doc) {
  const body = doc.getElementsByTagNameNS(XHTML, 'body')[0];
  if (body) setSmallCapitals(doc, body);
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n' +
    new window.XMLSerializer().serializeToString(doc)
  );
}

function el(doc, name, { className, text } = {}) {
  const node = doc.createElementNS(XHTML, name);
  if (className) node.setAttribute('class', className);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

// As OfficeLeader.vue: "trust; *" is set "trust;&nbsp;*".
function verseText(content) {
  return String(content || '')
    .replace(' *', '*')
    .replace('*', ' *');
}

const INDENTS = {
  hangingIndent: 'hanging-indent',
  'hanging-indent': 'hanging-indent',
  hangingIdent: 'hanging-indent',
  indent: 'indent',
};

function lineClasses(line, base) {
  return [
    base,
    INDENTS[String(line.indented || '').trim()],
    line.extra_space_before ? 'space-before' : null,
  ]
    .filter(Boolean)
    .join(' ');
}

/*
  Reading and other HTML from the API, made safe and well-formed: no audio
  players, scripts, styles or data- attributes, and only elements an
  e-reader understands. A link keeps only its words: some NABRE readings link
  to notes and passages that aren't in the book, which makes it invalid.
*/
function appendHtml(doc, parent, html) {
  const clean = DOMPurify.sanitize(String(html || ''), {
    FORBID_TAGS: ['a', 'iframe', 'script', 'style', 'audio', 'video', 'form'],
    FORBID_ATTR: ['style', 'id'],
    ALLOW_DATA_ATTR: false,
  });
  if (!clean.trim()) return;
  const parsed = new window.DOMParser().parseFromString(
    `<!DOCTYPE html><html><body>${clean}</body></html>`,
    'text/html'
  );
  const wrapper = el(doc, 'div', { className: 'html' });
  for (const node of Array.from(parsed.body.childNodes)) {
    wrapper.append(doc.importNode(node, true));
  }
  // Empty spans that only marked audio positions.
  wrapper.querySelectorAll('span').forEach((span) => {
    if (!span.childNodes.length && !span.attributes.length) span.remove();
  });
  parent.append(wrapper);
}

/*
  The day's name comes from the API as a little HTML ("Thursday after the
  Third Sunday in Advent <em>(O Adonai / O Lord of Might)</em>"). The page
  keeps its italics; the contents and the file titles take the words alone.
*/
const FEAST_TAGS = ['em', 'i', 'strong', 'b', 'sup', 'sub', 'small', 'br'];

function feastMarkup(html) {
  return DOMPurify.sanitize(String(html || ''), {
    ALLOWED_TAGS: FEAST_TAGS,
    ALLOWED_ATTR: [],
  });
}

export function feastText(html) {
  const parsed = new window.DOMParser().parseFromString(
    `<!DOCTYPE html><html><body>${feastMarkup(html)}</body></html>`,
    'text/html'
  );
  return parsed.body.textContent.replace(/\s+/g, ' ').trim();
}

function appendFeast(doc, parent, html) {
  const parsed = new window.DOMParser().parseFromString(
    `<!DOCTYPE html><html><body>${feastMarkup(html)}</body></html>`,
    'text/html'
  );
  const p = el(doc, 'p', { className: 'feast' });
  for (const node of Array.from(parsed.body.childNodes)) {
    p.append(doc.importNode(node, true));
  }
  parent.append(p);
}

/** Append an office's lines to `body`, as OfficeLines.vue draws them. */
export function appendLines(doc, body, modules) {
  for (const module of modules || []) {
    for (const line of module.lines || []) {
      const type = String(line.line_type || 'congregation').trim();
      const content = line.content;
      switch (type) {
        case 'speaker':
        case 'audio':
          break;
        case 'heading':
          body.append(el(doc, 'h2', { text: content }));
          break;
        case 'subheading':
          body.append(
            el(doc, 'h3', {
              className: line.psalm_section ? 'psalm-section' : undefined,
              text: content,
            })
          );
          break;
        case 'citation':
          body.append(el(doc, 'p', { className: 'citation', text: content }));
          break;
        case 'rubric':
          body.append(el(doc, 'p', { className: 'rubric', text: content }));
          break;
        case 'spacer':
          body.append(el(doc, 'div', { className: 'spacer' }));
          break;
        case 'html':
          appendHtml(doc, body, content);
          break;
        case 'leader_dialogue':
        case 'congregation_dialogue': {
          const people = type === 'congregation_dialogue';
          const p = el(doc, 'p', {
            className: people ? 'versicle response' : 'versicle',
          });
          p.append(
            el(doc, 'span', {
              className: 'who',
              text: people ? 'People' : 'Officiant',
            }),
            ' '
          );
          const words = el(doc, people ? 'strong' : 'span', {
            text: content,
          });
          p.append(words);
          body.append(p);
          break;
        }
        default: {
          // leader, reader, congregation
          const people = type === 'congregation';
          const p = el(doc, 'p', {
            className: lineClasses(line, people ? 'congregation' : 'leader'),
          });
          if (line.preface) {
            p.append(
              el(doc, 'sup', { className: 'versenum', text: line.preface }),
              ' '
            );
          }
          p.append(
            people
              ? el(doc, 'strong', { text: verseText(content) })
              : doc.createTextNode(verseText(content))
          );
          body.append(p);
        }
      }
    }
  }
}

/** One office of one day, as an XHTML file of the book. */
export function officePage(item, data, lang = 'en') {
  const card = data?.calendar_day || {};
  const evening = EVENING_OFFICES.includes(item.office);
  const feastHtml =
    (evening && card.primary_evening_feast) || card.primary_feast || '';
  const feast = feastText(feastHtml);
  const title = `${item.label}, ${longDate(item.date)}`;
  const { doc, body } = newDocument(title, lang);
  const header = el(doc, 'header', { className: 'office-title' });
  const h1 = el(doc, 'h1', { text: item.label });
  h1.setAttribute('id', 'top');
  header.append(
    h1,
    el(doc, 'p', { className: 'date', text: longDate(item.date) })
  );
  if (feast) appendFeast(doc, header, feastHtml);
  body.append(header);
  appendLines(doc, body, data?.modules);
  return {
    id: `${isoDate(item.date)}-${item.serviceType}-${item.office}`.replace(
      /_/g,
      '-'
    ),
    href: `text/${isoDate(item.date)}-${item.serviceType}-${item.office}.xhtml`,
    title: item.label,
    date: item.date,
    feast,
    xhtml: serialize(doc),
  };
}

/* ---------------------------------------------------------------- EPUB */

const STYLE = `
@charset "utf-8";
body { font-family: serif; line-height: 1.4; margin: 0 0.5em; }
h1, h2, h3 { font-weight: normal; text-align: center; page-break-after: avoid; }
h1 { font-size: 1.5em; margin: 1em 0 0.2em; font-variant: small-caps; letter-spacing: 0.08em; }
h2 { font-size: 1.05em; margin: 1.6em 0 0.4em; font-variant: small-caps; letter-spacing: 0.1em; }
h3 { font-size: 1em; margin: 0.6em 0 0.4em; font-style: italic; }
h3.psalm-section { font-style: normal; font-variant: small-caps; }
.office-title { margin-bottom: 1.2em; }
.office-title .date, .office-title .feast { text-align: center; margin: 0; }
.office-title .feast { font-style: italic; }
.office-title .feast em, .office-title .feast i { font-style: normal; }
p { margin: 0.35em 0; text-indent: 0; }
p.rubric { font-style: italic; font-size: 0.85em; }
p.citation { text-align: right; font-variant: small-caps; margin-top: 0.2em; }
p.hanging-indent { margin-left: 1.2em; text-indent: -1.2em; }
p.indent { margin-left: 1.2em; }
p.space-before { margin-top: 0.8em; }
p.versicle { margin-left: 5em; text-indent: -5em; }
p.versicle.drop-cap { margin-left: 5em; text-indent: -5em; }
p.versicle .who { display: inline-block; width: 5em; text-indent: 0; font-style: italic; font-size: 0.85em; }
sup, .versenum, .verse-num { font-size: 0.6em; vertical-align: super; line-height: 0; }
.spacer { height: 0.6em; }
.small-caps, .divine-name { font-variant: small-caps; }
span.sc { font-size: 0.78em; }
.html h3 { font-style: italic; }
.title-page { text-align: center; margin-top: 3em; }
.title-page h1 { font-size: 2em; }
.title-page p { margin: 0.6em 0; }
.title-page .note { font-size: 0.85em; font-style: italic; margin-top: 2em; }
nav ol { list-style-type: none; padding-left: 1em; }
`;

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function uuid() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function titlePage({ title, subtitle, offices, note, lang }) {
  const { doc, body } = newDocument(title, lang, 'style.css');
  const section = el(doc, 'section', { className: 'title-page' });
  section.setAttributeNS(EPUB_NS, 'epub:type', 'titlepage');
  section.append(
    el(doc, 'h1', { text: title }),
    el(doc, 'p', { text: subtitle }),
    el(doc, 'p', { text: offices.join(' · ') }),
    el(doc, 'p', { className: 'note', text: note })
  );
  const contents = el(doc, 'p', { className: 'contents-link' });
  const link = el(doc, 'a', { text: 'Contents' });
  link.setAttribute('href', 'nav.xhtml');
  contents.append(link);
  section.append(contents);
  body.append(section);
  return serialize(doc);
}

// Pages grouped month → day → office, for the contents.
function groupPages(pages) {
  const months = [];
  for (const page of pages) {
    const monthName = `${MONTHS[page.date.getMonth()]} ${page.date.getFullYear()}`;
    let month = months[months.length - 1];
    if (!month || month.name !== monthName) {
      month = { name: monthName, days: [] };
      months.push(month);
    }
    const key = isoDate(page.date);
    let day = month.days[month.days.length - 1];
    if (!day || day.key !== key) {
      // The day's own name (the morning's feast), as in the calendar.
      const dayName = longDate(page.date);
      day = {
        key,
        name: page.feast ? `${dayName}: ${page.feast}` : dayName,
        pages: [],
      };
      month.days.push(day);
    }
    day.pages.push(page);
  }
  return months;
}

function navDocument(title, pages, lang) {
  const months = groupPages(pages);
  const items = months
    .map(
      (month) =>
        `<li><a href="${month.days[0].pages[0].href}">${escapeXml(month.name)}</a><ol>` +
        month.days
          .map(
            (day) =>
              `<li><a href="${day.pages[0].href}">${escapeXml(day.name)}</a><ol>` +
              day.pages
                .map(
                  (page) =>
                    `<li><a href="${page.href}">${escapeXml(page.title)}</a></li>`
                )
                .join('') +
              '</ol></li>'
          )
          .join('') +
        '</ol></li>'
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n' +
    `<html xmlns="${XHTML}" xmlns:epub="${EPUB_NS}" lang="${lang}" xml:lang="${lang}">` +
    `<head><meta charset="utf-8"/><title>${escapeXml(title)}</title>` +
    '<link rel="stylesheet" type="text/css" href="style.css"/></head><body>' +
    `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${items}</ol></nav>` +
    '</body></html>'
  );
}

function ncxDocument(id, title, pages) {
  const months = groupPages(pages);
  // Each page has one play order, in reading order; a month and a day point
  // to their first page and share its number, as the NCX format requires.
  const orders = new Map(pages.map((page, index) => [page.href, index + 1]));
  let count = 0;
  const point = (label, src, children = '') => {
    count += 1;
    return (
      `<navPoint id="np-${count}" playOrder="${orders.get(src)}">` +
      `<navLabel><text>${escapeXml(label)}</text></navLabel>` +
      `<content src="${src}"/>${children}</navPoint>`
    );
  };
  const navMap = months
    .map((month) =>
      point(
        month.name,
        month.days[0].pages[0].href,
        month.days
          .map((day) =>
            point(
              day.name,
              day.pages[0].href,
              day.pages.map((page) => point(page.title, page.href)).join('')
            )
          )
          .join('')
      )
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">' +
    `<head><meta name="dtb:uid" content="urn:uuid:${id}"/>` +
    '<meta name="dtb:depth" content="3"/>' +
    '<meta name="dtb:totalPageCount" content="0"/>' +
    '<meta name="dtb:maxPageNumber" content="0"/></head>' +
    `<docTitle><text>${escapeXml(title)}</text></docTitle>` +
    `<navMap>${navMap}</navMap></ncx>`
  );
}

function opfDocument({ id, title, lang, pages, modified, cover = false }) {
  const manifest = [
    ...(cover
      ? [
          '<item id="cover-image" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>',
          '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>',
        ]
      : []),
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="style" href="style.css" media-type="text/css"/>',
    '<item id="title-page" href="title.xhtml" media-type="application/xhtml+xml"/>',
    ...pages.map(
      (page) =>
        `<item id="p-${page.id}" href="${page.href}" media-type="application/xhtml+xml"/>`
    ),
  ].join('');
  const spine = [
    ...(cover ? ['<itemref idref="cover"/>'] : []),
    '<itemref idref="title-page"/>',
    '<itemref idref="nav" linear="no"/>',
    ...pages.map((page) => `<itemref idref="p-${page.id}"/>`),
  ].join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    `<dc:identifier id="book-id">urn:uuid:${id}</dc:identifier>` +
    `<dc:title>${escapeXml(title)}</dc:title>` +
    `<dc:language>${lang}</dc:language>` +
    '<dc:creator>The Daily Office (dailyoffice2019.com)</dc:creator>' +
    '<dc:publisher>dailyoffice2019.com</dc:publisher>' +
    '<dc:source>The Book of Common Prayer (2019)</dc:source>' +
    `<meta property="dcterms:modified">${modified}</meta>` +
    // For EPUB 2 readers and Kindle, which look for the cover here.
    (cover ? '<meta name="cover" content="cover-image"/>' : '') +
    '</metadata>' +
    `<manifest>${manifest}</manifest>` +
    `<spine toc="ncx">${spine}</spine>` +
    (cover
      ? '<guide><reference type="cover" title="Cover" href="cover.xhtml"/></guide>'
      : '') +
    '</package>'
  );
}

// The cover image alone on the first page, filling it.
function coverPage(title, lang) {
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n' +
    `<html xmlns="${XHTML}" xmlns:epub="${EPUB_NS}" lang="${lang}" xml:lang="${lang}">` +
    `<head><meta charset="utf-8"/><title>${escapeXml(title)}</title>` +
    '<style>html, body { margin: 0; padding: 0; height: 100%; text-align: center; } img { height: 100%; max-width: 100%; object-fit: contain; }</style></head>' +
    '<body><section epub:type="cover">' +
    `<img src="cover.jpg" alt="${escapeXml(title)}"/>` +
    '</section></body></html>'
  );
}

const CONTAINER =
  '<?xml version="1.0" encoding="utf-8"?>\n' +
  '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
  '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>' +
  '</container>';

/**
  Package the pages as an EPUB 3 book (with an NCX for older readers).
  Returns the file's bytes.
*/
export function buildEpub({
  title,
  subtitle,
  offices,
  note,
  pages,
  language = 'english',
  now = new Date(),
  // The cover (a JPEG file's bytes; see ebookCover.js), if there is one.
  cover = null,
}) {
  const lang = LANGUAGE_CODES[language] || 'en';
  const id = uuid();
  const modified = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const files = {
    // First and uncompressed, as the EPUB specification requires.
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(CONTAINER),
    'OEBPS/content.opf': strToU8(
      opfDocument({ id, title, lang, pages, modified, cover: !!cover })
    ),
    'OEBPS/nav.xhtml': strToU8(navDocument(title, pages, lang)),
    'OEBPS/toc.ncx': strToU8(ncxDocument(id, title, pages)),
    'OEBPS/style.css': strToU8(STYLE),
    'OEBPS/title.xhtml': strToU8(
      titlePage({ title, subtitle, offices, note, lang })
    ),
  };
  for (const page of pages) {
    files[`OEBPS/${page.href}`] = strToU8(page.xhtml);
  }
  if (cover) {
    // Already compressed.
    files['OEBPS/cover.jpg'] = [cover, { level: 0 }];
    files['OEBPS/cover.xhtml'] = strToU8(coverPage(title, lang));
  }
  return zipSync(files, { level: 9 });
}

/** "Daily Office - Advent 2026.epub" */
export function ebookFileName(season) {
  return `Daily Office - ${season.title.replace('–', '-')}.epub`;
}
