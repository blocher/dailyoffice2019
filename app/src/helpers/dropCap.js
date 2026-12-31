/*
  Drop caps
  =========
  Marks the opening paragraph of a scripture reading so book.css can set its
  first letter as a large red initial, as in printed breviaries. The text
  itself is left as it is, so the audio player still finds every word.

  A verse or chapter number before the first word is marked too, and hidden
  while drop caps are on: the initial stands for the start of the reading,
  and the citation above it names the verse.

  A quotation mark (or bracket) before the first word would be enlarged with
  the letter, as ::first-letter takes both. It is hidden too, and named in
  data-opening-quote on the paragraph, from which book.css draws it at the
  size of the text, in the margin beside the initial.

  A reading opens with a woodcut initial (drop-cap--woodcut, book.css), and
  so does each psalm: the Readings page sends each as a div.psalm, which gets
  one at its first verse. In the Offices psalms arrive as lines, marked by
  officeDropCapLines below, with the Gloria Patri and the other texts the
  server flags (canticles, creeds, collects and so on); officeWoodcutLines
  picks the openings among them that take a woodcut.
*/
import { displayState } from '@/helpers/displayPreferences';
import { GLORIA_PATRI, paintedInitial } from '@/helpers/paintedInitials';

const WOODCUT = ['drop-cap', 'drop-cap--woodcut'];

const NUMBER_CLASSES = [
  'versenum',
  'verse-num',
  'verse-number',
  'chapternum',
  'vnumVis',
];

// Quotation marks and brackets before a text's first word.
export const OPENING_MARKS =
  /^\s*[\p{Ps}\p{Pi}\p{Pf}"'¿¡][\p{Ps}\p{Pi}\p{Pf}"'¿¡\s]*/u;

/*
  What stands before the paragraph's first word: its number markers, and the
  text nodes that open with quotation marks. Null when its first text is not a
  word to set as an initial (an empty paragraph, or one in a heading).
*/
function beforeFirstWord(paragraph) {
  const markers = [];
  const quotes = [];
  const walker = paragraph.ownerDocument.createTreeWalker(
    paragraph,
    window.NodeFilter.SHOW_TEXT
  );
  let node = walker.nextNode();
  while (node) {
    if (node.data.trim()) {
      const marker = node.parentElement?.closest(
        NUMBER_CLASSES.map((name) => `.${name}`).join(', ')
      );
      if (marker && paragraph.contains(marker)) {
        if (!markers.includes(marker)) markers.push(marker);
      } else {
        if (OPENING_MARKS.test(node.data)) quotes.push(node);
        if (/[\p{L}\p{N}]/u.test(node.data)) return { markers, quotes };
        // A mark can stand alone, with the words in an element after it.
        if (node.data.replace(OPENING_MARKS, '')) return null;
      }
    }
    node = walker.nextNode();
  }
  return null;
}

/*
  Mark one paragraph for an initial, with the `classes` given, and set aside
  what stands before its first word.
*/
function markParagraph(paragraph, { markers, quotes }, classes) {
  paragraph.classList.add(...classes);
  markers.forEach((marker) => marker.classList.add('drop-cap-number'));
  if (!quotes.length) return;
  const marks = quotes.map((node) => {
    const [mark] = node.data.match(OPENING_MARKS);
    const span = paragraph.ownerDocument.createElement('span');
    span.className = 'drop-cap-quote';
    span.textContent = mark;
    node.before(span);
    node.data = node.data.slice(mark.length);
    return mark;
  });
  paragraph.dataset.openingQuote = marks.join('').replace(/\s+/g, '');
}

/*
  Mark the first paragraph in `container` that opens with a word, with the
  `classes` given. Returns whether one was marked. A reading set as poetry
  comes as a div.poetry of lines, with no paragraphs: the div stands for
  one.
*/
function markOpening(container, classes = ['drop-cap']) {
  for (const paragraph of container.querySelectorAll('p, div.poetry')) {
    if (paragraph.closest('h1, h2, h3, h4, h5, h6')) continue;
    if (paragraph.matches('div') && paragraph.querySelector('p')) continue;
    const before = beforeFirstWord(paragraph);
    if (before === null) {
      if (paragraph.textContent.trim()) return false;
      continue;
    }
    markParagraph(paragraph, before, classes);
    return true;
  }
  return false;
}

function markSecondaryParagraphs(container) {
  for (const paragraph of container.querySelectorAll('p')) {
    if (
      paragraph.classList.contains('drop-cap') ||
      paragraph.closest('h1, h2, h3, h4, h5, h6')
    ) {
      continue;
    }
    const before = beforeFirstWord(paragraph);
    if (before === null) continue;
    markParagraph(paragraph, before, ['drop-cap', 'drop-cap--lombardic']);
  }
}

/** The reading's HTML with its opening paragraph marked for a drop cap. */
export function markDropCap(html) {
  if (!html || typeof window === 'undefined' || !window.DOMParser) return html;
  const doc = new window.DOMParser().parseFromString(
    `<body>${html}</body>`,
    'text/html'
  );
  const body = doc.body;
  // A short reading can arrive as bare text; set it as a paragraph.
  if (!body.querySelector('p, div, h1, h2, h3, h4, h5, h6, iframe')) {
    if (!/[\p{L}\p{N}]/u.test(body.textContent)) return html;
    const paragraph = doc.createElement('p');
    paragraph.append(...body.childNodes);
    body.append(paragraph);
  }
  const psalms = body.querySelectorAll('.psalm');
  let marked;
  if (psalms.length) {
    marked =
      Array.from(psalms).filter((psalm) => markOpening(psalm, WOODCUT)).length >
      0;
  } else {
    marked = markOpening(body, WOODCUT);
    if (marked) markSecondaryParagraphs(body);
  }
  return marked ? body.innerHTML : html;
}

// A psalm's heading in the Offices: "Psalm 31", "Salmo 31", "詩篇 31".
const PSALM_HEADING = /^(Psalm|Salmo|詩篇)\s/;

// Lines the server may flag (office.api.line.drop_cap).
const FLAGGED_LINE_TYPES = [
  'leader',
  'congregation',
  'reader',
  'leader_dialogue',
  'congregation_dialogue',
];

function isVerse(line) {
  return (
    line.indented === 'hangingIndent' &&
    ['leader', 'congregation'].includes(line.line_type)
  );
}

/*
  The indexes of an office module's lines that open with a drop cap: the
  first half-verse after each psalm's heading, each Gloria Patri (as in the
  St. Bernard Breviary), and the lines the server flags with drop_cap: the
  first line of each canticle, creed, confession, absolution, Lord's Prayer,
  collect, closing prayer, opening sentence, dismissal and grace, of the Great
  Litany, and the first versicle of each set (the preces, suffrages). Lines
  are numbered as the module lists them.
*/
export function officeDropCapLines(lines) {
  const opening = officePsalmOpenings(lines);
  (lines || []).forEach((line, index) => {
    if (line.drop_cap && FLAGGED_LINE_TYPES.includes(line.line_type)) {
      opening.add(index);
    }
    if (isVerse(line) && GLORIA_PATRI.test(String(line.content || '').trim())) {
      opening.add(index);
    }
  });
  return opening;
}

/*
  The indexes of the lines that open a psalm: the first half-verse after each
  psalm's heading. These take a woodcut initial (book.css), as the psalms do
  in the St. Bernard Breviary.
*/
export function officePsalmOpenings(lines) {
  const opening = new Set();
  let inPsalm = false;
  (lines || []).forEach((line, index) => {
    if (line.line_type === 'heading') {
      inPsalm = PSALM_HEADING.test(String(line.content || '').trim());
    } else if (isVerse(line)) {
      if (inPsalm) opening.add(index);
      inPsalm = false;
    }
  });
  return opening;
}

// The office modules (by the server's module names) whose texts open with a
// woodcut initial.
const READING_MODULES = [
  'First Reading',
  'Second Reading',
  'Third Reading',
  'Reading',
  'Scripture',
];
const CANTICLE_MODULES = [
  'Invitatory',
  'First Canticle',
  'Second Canticle',
  'Nunc Dimittis',
];
const CREED_MODULES = ["The Apostle's Creed"];
const CONFESSION_MODULES = ['Confession of Sin', 'Confession'];
const PRAYER_MODULES = [
  'The Prayers',
  'Prayers',
  'Collect(s) of the Day',
  'Additional Collects',
  'Final Prayers',
];
const DIALOGUE_LINE_TYPES = ['leader_dialogue', 'congregation_dialogue'];

const isDialogue = (line) => DIALOGUE_LINE_TYPES.includes(line?.line_type);
const isGloria = (line) =>
  GLORIA_PATRI.test(String(line?.content || '').trim());

/*
  Which of an office's openings take a woodcut initial; the rest keep the
  Lombardic one (book.css). `modules` lists each module as { name, lines,
  openings }, its openings being the indexes of the lines that open a text
  (officeDropCapLines). Returns a Set of line indexes for each module.

  A woodcut opens each psalm, reading, canticle (the invitatory among them)
  and creed, the confession itself (not the bidding before it or the
  absolution), and each prayer: the Lord's Prayer, the collects, the General
  Thanksgiving. Prayers that follow one another share one, on the first: the
  Collect of the Day and the collects after it, the General Thanksgiving and
  the Prayer of St. John Chrysostom. Versicles between them, or another
  section, end the run. The opening sentence, the absolution, the versicles,
  the Gloria Patri and the dismissal keep the Lombardic initial. A reading
  the server sends as HTML gets its woodcut from markDropCap.
*/
export function officeWoodcutLines(modules) {
  let afterPrayer = false;
  return (modules || []).map(({ name, lines = [], openings } = {}) => {
    const woodcuts = officePsalmOpenings(lines);
    const texts = [...(openings || [])]
      .filter((index) => lines[index] && !isGloria(lines[index]))
      .sort((a, b) => a - b);
    const first = (test) => {
      const index = texts.find((i) => test(lines[i]));
      if (index !== undefined) woodcuts.add(index);
    };
    if (READING_MODULES.includes(name)) {
      if (!lines.some((line) => line.line_type === 'html')) {
        first((line) => !isDialogue(line));
      }
    } else if (CANTICLE_MODULES.includes(name)) {
      first((line) => !isDialogue(line));
    } else if (CREED_MODULES.includes(name)) {
      first(() => true);
    } else if (CONFESSION_MODULES.includes(name)) {
      first((line) => line.line_type === 'congregation');
    }
    if (PRAYER_MODULES.includes(name)) {
      const opens = new Set(texts);
      lines.forEach((line, index) => {
        if (isDialogue(line)) {
          afterPrayer = false;
        } else if (opens.has(index)) {
          if (!afterPrayer) woodcuts.add(index);
          afterPrayer = true;
        }
      });
    } else {
      afterPrayer = false;
    }
    return woodcuts;
  });
}

/*
  An office module's openings without those that a painted initial stands
  over (PaintedTitle.vue): the text after such a title starts plainly, so that
  a psalm or canticle has only the one initial. Its Gloria Patri keeps its
  own. With `painted`, the module's text is under one from its first line.
*/
export function withoutPaintedOpenings(openings, lines, painted = false) {
  const kept = new Set(openings);
  let under = painted;
  lines.forEach((line, index) => {
    if (line.line_type === 'heading') under = false;
    if (line.picture && paintedInitial(line.picture, line.content)) {
      under = true;
    }
    if (under && !isDialogue(line) && !isGloria(line)) kept.delete(index);
  });
  return kept;
}

/*
  Room beside an initial
  ======================
  An initial set with initial-letter reaches down two lines (three for a
  psalm's woodcut initial, src/styles/book.css). In the
  Offices a psalm verse, canticle or creed comes as one paragraph per line;
  the browser keeps the following paragraphs clear of the initial, but a
  hanging indent pulls a line's first words back over it (the "I" of the
  Apostles' Creed, the "O" of the Venite). Lines beside an initial lose their
  hanging indent, so they start where the first line's text does, as in a
  single paragraph. (With the float that other browsers use, the following
  lines already wrap around the initial.)
*/
const ROOM = 'data-initial-room';

function firstCharacter(paragraph, after = 0) {
  const walker = paragraph.ownerDocument.createTreeWalker(
    paragraph,
    window.NodeFilter.SHOW_TEXT
  );
  let skipped = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Neither the hidden verse number or quotation mark nor a symbol shown as
    // an image (such as a cross before the first word) is the text's first
    // character.
    if (
      node.parentElement?.closest(
        '.drop-cap-number, .drop-cap-quote, [role="img"]'
      )
    ) {
      continue;
    }
    for (let i = 0; i < node.data.length; i += 1) {
      if (/\s/.test(node.data[i])) continue;
      if (skipped < after) {
        skipped += 1;
        continue;
      }
      const range = paragraph.ownerDocument.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      // Text that is not drawn (a verse number hidden by the reader's
      // settings) has no box, and would measure as the window's left edge.
      if (range.getClientRects && !range.getClientRects().length) break;
      return range.getBoundingClientRect();
    }
  }
  return null;
}

function initialLines(paragraph) {
  const style = window.getComputedStyle(paragraph, '::first-letter');
  const value = style.initialLetter || style.webkitInitialLetter || '';
  const lines = parseFloat(value);
  return Number.isFinite(lines) ? lines : 0;
}

/*
  Beside a painted initial (.beside-initial, book.css) each half of a verse is
  a block of its own. Where the picture ends between the halves, the second
  one would go back to the margin: keep it under the first.
*/
function keepVersesTogether(root) {
  let edge = 0;
  for (const half of root.querySelectorAll('.beside-initial p')) {
    const { left } = half.getBoundingClientRect();
    if (!half.classList.contains('indent')) {
      edge = left;
    } else if (edge > left + 0.5) {
      const padding = parseFloat(
        window.getComputedStyle(half).paddingInlineStart
      );
      half.setAttribute(ROOM, '');
      half.style.paddingInlineStart = `${edge - left + (padding || 0)}px`;
    }
  }
}

/*
  The top of an element where it begins. In the book view a paragraph can run
  over several pages, which are columns side by side: its bounding box takes
  in all of them, and so starts at the top of the page.
*/
function startingTop(element) {
  const parts = Array.from(element.getClientRects?.() || []);
  const first = parts.find(({ height }) => height > 0);
  return (first || element.getBoundingClientRect()).top;
}

export function makeRoomBesideInitials(root) {
  if (!root?.querySelectorAll || typeof window === 'undefined') return;
  for (const line of root.querySelectorAll(`[${ROOM}]`)) {
    line.style.removeProperty('text-indent');
    line.style.removeProperty('padding-inline-start');
    line.removeAttribute(ROOM);
  }
  keepVersesTogether(root);
  const paragraphs = Array.from(root.querySelectorAll('p'));
  for (const paragraph of root.querySelectorAll(
    'p.drop-cap:not(.drop-cap--dialogue)'
  )) {
    const lines = initialLines(paragraph);
    if (lines < 2) continue;
    const lineHeight = parseFloat(
      window.getComputedStyle(paragraph).lineHeight
    );
    const top = startingTop(paragraph);
    // Where the text beside the initial begins: its first word after the
    // initial letter (the second visible character).
    const beside = firstCharacter(paragraph, 1);
    if (!Number.isFinite(lineHeight) || !beside) continue;
    const bottom = top + lines * lineHeight;
    for (const line of paragraphs.slice(paragraphs.indexOf(paragraph) + 1)) {
      if (!line.getBoundingClientRect().height) continue;
      if (startingTop(line) >= bottom - lineHeight / 2) break;
      let start = firstCharacter(line);
      if (!start || start.left >= beside.left - 0.5) continue;
      line.setAttribute(ROOM, '');
      line.style.textIndent = '0px';
      start = firstCharacter(line);
      if (!start || start.left >= beside.left - 0.5) continue;
      // Still short of it: add the difference to the line's own padding.
      const padding = parseFloat(
        window.getComputedStyle(line).paddingInlineStart
      );
      line.style.paddingInlineStart = `${
        beside.left - start.left + (padding || 0)
      }px`;
    }
  }
}

/*
  Keep room beside the initials in `element` as the page reflows: a new
  width, text size or typeface. Returns { arrange, stop }; call arrange after
  the content changes and stop when the element goes away.
*/
export function keepRoomBesideInitials(element) {
  const nextFrame = window.requestAnimationFrame
    ? (callback) => window.requestAnimationFrame(callback)
    : (callback) => window.setTimeout(callback, 0);
  const cancelFrame = window.cancelAnimationFrame
    ? (id) => window.cancelAnimationFrame(id)
    : (id) => window.clearTimeout(id);
  let frame = 0;
  const arrange = () => {
    cancelFrame(frame);
    frame = nextFrame(() => makeRoomBesideInitials(element));
  };
  const observer = window.ResizeObserver
    ? new window.ResizeObserver(arrange)
    : null;
  observer?.observe(element);
  // The initials' typeface loads only when first used, after the lines are
  // drawn; measure again once it (or any other typeface) arrives.
  document.fonts?.ready.then(arrange);
  if (displayState.dropCaps) {
    for (const family of ['Junicode Lombardic', 'Shaw Woodcut']) {
      document.fonts?.load?.(`1em "${family}"`).then(arrange, () => {});
    }
  }
  document.fonts?.addEventListener?.('loadingdone', arrange);
  arrange();
  return {
    arrange,
    stop() {
      cancelFrame(frame);
      observer?.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', arrange);
    },
  };
}
