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
  their first verse, one per psalm. In the Offices psalms arrive as lines,
  marked by psalmDropCapLines below.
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
  Mark the first paragraph in `container` that opens with a word. Returns
  whether one was marked.
*/
function markOpening(container) {
  for (const paragraph of container.querySelectorAll('p')) {
    if (paragraph.closest('h1, h2, h3, h4, h5, h6')) continue;
    const markers = leadingNumbers(paragraph);
    if (markers === null) {
      if (paragraph.textContent.trim()) return false;
      continue;
    }
    paragraph.classList.add('drop-cap');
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
  const psalms = body.querySelectorAll('.psalm');
  const marked = psalms.length
    ? Array.from(psalms).filter(markOpening).length > 0
    : markOpening(body);
  return marked ? body.innerHTML : html;
}

// A psalm's heading in the Offices: "Psalm 31", "Salmo 31", "詩篇 31".
const PSALM_HEADING = /^(Psalm|Salmo|詩篇)\s/;

/*
  The indexes of an office module's lines that open a psalm: the first
  half-verse after each psalm's heading. Lines are numbered as the module
  lists them.
*/
export function psalmDropCapLines(lines) {
  const opening = new Set();
  let inPsalm = false;
  (lines || []).forEach((line, index) => {
    if (line.line_type === 'heading') {
      inPsalm = PSALM_HEADING.test(String(line.content || '').trim());
    } else if (
      inPsalm &&
      line.indented === 'hangingIndent' &&
      ['leader', 'congregation'].includes(line.line_type)
    ) {
      opening.add(index);
      inPsalm = false;
    }
  });
  return opening;
}
