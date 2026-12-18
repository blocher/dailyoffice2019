/*
  Drop caps
  =========
  Marks the opening paragraph of a scripture reading so book.css can set its
  first letter as a large red initial, as in printed breviaries. Only classes
  are added: the text itself is left as it is, so the audio player still finds
  every word.

  A verse or chapter number before the first word is marked too, and hidden
  while drop caps are on: the initial stands for the start of the reading,
  and the citation above it names the verse.

  Psalms (the Readings page sends each as a div.psalm) get an initial at
  their first verse, one per psalm, marked drop-cap--woodcut: a psalm opens
  with a woodcut initial (book.css). In the Offices psalms arrive as lines,
  marked by officeDropCapLines below, with the Gloria Patri and the other
  texts the server flags (canticles, creeds, collects and so on).
*/

const NUMBER_CLASSES = [
  'versenum',
  'verse-num',
  'verse-number',
  'chapternum',
  'vnumVis',
];

/*
  The paragraph's leading number markers, or null when its first text is not
  a word to set as an initial (an empty paragraph, or one in a heading).
*/
function leadingNumbers(paragraph) {
  const markers = [];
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
        return /[\p{L}\p{N}]/u.test(node.data) ? markers : null;
      }
    }
    node = walker.nextNode();
  }
  return null;
}

/*
  Mark the first paragraph in `container` that opens with a word, with the
  `classes` given. Returns whether one was marked.
*/
function markOpening(container, classes = ['drop-cap']) {
  for (const paragraph of container.querySelectorAll('p')) {
    if (paragraph.closest('h1, h2, h3, h4, h5, h6')) continue;
    const markers = leadingNumbers(paragraph);
    if (markers === null) {
      if (paragraph.textContent.trim()) return false;
      continue;
    }
    paragraph.classList.add(...classes);
    markers.forEach((marker) => marker.classList.add('drop-cap-number'));
    return true;
  }
  return false;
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
  const marked = psalms.length
    ? Array.from(psalms).filter((psalm) =>
        markOpening(psalm, ['drop-cap', 'drop-cap--woodcut'])
      ).length > 0
    : markOpening(body);
  return marked ? body.innerHTML : html;
}

// A psalm's heading in the Offices: "Psalm 31", "Salmo 31", "詩篇 31".
const PSALM_HEADING = /^(Psalm|Salmo|詩篇)\s/;

// The Gloria Patri after the psalms and canticles, in each language.
const GLORIA_PATRI =
  /^(Glory be to the Father|Gloria al Padre|但願榮耀歸於聖父)/;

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
  in the St. Bernard Breviary; the other openings keep the Lombardic one.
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

/*
  Room beside an initial
  ======================
  An initial set with initial-letter reaches down three lines (two where it
  opens a verse set in half-lines, src/styles/book.css). In the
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
    if (node.parentElement?.closest('.drop-cap-number')) continue;
    for (let i = 0; i < node.data.length; i += 1) {
      if (/\s/.test(node.data[i])) continue;
      if (skipped < after) {
        skipped += 1;
        continue;
      }
      const range = paragraph.ownerDocument.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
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

export function makeRoomBesideInitials(root) {
  if (!root?.querySelectorAll || typeof window === 'undefined') return;
  for (const line of root.querySelectorAll(`[${ROOM}]`)) {
    line.style.removeProperty('text-indent');
    line.style.removeProperty('padding-inline-start');
    line.removeAttribute(ROOM);
  }
  const paragraphs = Array.from(root.querySelectorAll('p'));
  for (const paragraph of root.querySelectorAll(
    'p.drop-cap:not(.drop-cap--dialogue)'
  )) {
    const lines = initialLines(paragraph);
    if (lines < 2) continue;
    const lineHeight = parseFloat(
      window.getComputedStyle(paragraph).lineHeight
    );
    const top = paragraph.getBoundingClientRect().top;
    // Where the text beside the initial begins: its first word after the
    // initial letter (the second visible character).
    const beside = firstCharacter(paragraph, 1);
    if (!Number.isFinite(lineHeight) || !beside) continue;
    const bottom = top + lines * lineHeight;
    for (const line of paragraphs.slice(paragraphs.indexOf(paragraph) + 1)) {
      const box = line.getBoundingClientRect();
      if (!box.height) continue;
      if (box.top >= bottom - lineHeight / 2) break;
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
  for (const family of ['Junicode Lombardic', 'Shaw Woodcut']) {
    document.fonts?.load?.(`1em "${family}"`).then(arrange, () => {});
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
