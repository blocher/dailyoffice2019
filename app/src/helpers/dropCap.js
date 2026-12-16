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

/** The reading's HTML with its opening paragraph marked for a drop cap. */
export function markDropCap(html) {
  if (!html || typeof window === 'undefined' || !window.DOMParser) return html;
  const doc = new window.DOMParser().parseFromString(
    `<body>${html}</body>`,
    'text/html'
  );
  const body = doc.body;
  // Psalms are said verse by verse; they keep their numbers and no initial.
  if (body.querySelector('.psalm')) return html;
  for (const paragraph of body.querySelectorAll('p')) {
    if (paragraph.closest('h1, h2, h3, h4, h5, h6')) continue;
    const markers = leadingNumbers(paragraph);
    if (markers === null) {
      if (paragraph.textContent.trim()) return html;
      continue;
    }
    paragraph.classList.add('drop-cap');
    markers.forEach((marker) => marker.classList.add('drop-cap-number'));
    return body.innerHTML;
  }
  return html;
}
