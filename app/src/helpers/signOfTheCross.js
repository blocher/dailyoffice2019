/*
  The sign of the cross (✠)
  =========================
  Where it is customary among Anglicans to sign oneself with the cross, the
  offices can mark the place with ✠, as many breviaries and office books do.
  The mark is shown only when the reader turns on "Sign of the cross" in the
  Display panel; it is off to start. Being a display choice, it applies
  wherever these texts are said: the Daily Office, Family Prayer, and the
  book view.

  The places follow Anglo-Catholic custom, which largely keeps that of the
  Sarum and Roman offices. Each is supported by at least one of: the 1960
  Roman Breviary's general rules (nos. 263–265); "The Daily Office" (Fr.
  Nicholas Alford, ROCOR Western Rite, 2016, following the English Use); the
  "Manual of Catholic Worship" (Morehouse, 1934); and the St. Bernard
  Breviary, which the opening sentence, the cross before "open" at the
  invitatory, the creed's place and the preces' unmarked second versicle
  follow. In contemporary and traditional language:

  - the opening sentence of Scripture of each office, before its first
    word; not Compline's, a versicle ("The Lord Almighty grant us a
    peaceful night"), which keeps its cross at "Our help";
  - the opening versicles: "O Lord, open our lips" (a small cross on the
    lips, so the mark stands before "open") and "O God, make speed to save
    us" where it opens the office (Midday, Family Prayer), not where it
    follows "O Lord, open our lips" in the preces;
  - Compline's "Our help is in the Name of the Lord";
  - the absolution pronounced by a priest, in either form, and Compline's.
    The form for a lay officiant ("Grant to your faithful people ... pardon
    and peace") is a prayer, not an absolution, so it has none; its words are
    also a Sunday collect;
  - the Gospel canticles: the Benedictus, Magnificat and Nunc dimittis, at
    their first words;
  - the Apostles' Creed, at "the resurrection of the body", before "of the
    body";
  - Compline's closing blessing ("The almighty and merciful Lord ... bless us
    and keep us").

  The rules match the English texts. Only the words on the page change: the
  office audio and its word highlighting are unaffected.
*/
import { displayState } from '@/helpers/displayPreferences';

export const CROSS = '✠';

// Only text that is said: not headings, rubrics, citations or readings.
const SPOKEN_LINE_TYPES = [
  'leader',
  'congregation',
  'leader_dialogue',
  'congregation_dialogue',
  'reader',
];

// Each rule finds the place for the mark: the start of the match or, where the
// rule opens with a group, the end of that group (the words before the mark).
// Not a lookbehind: iPhones before iOS 16.4 can't read one, and the whole app
// would fail to start there.
export const RULES = [
  // Opening versicles
  /^(O Lord, )open (?:thou )?our lips/,
  /^O God, make speed to save us/,
  // Compline
  /^Our help is in the Name of the Lord/,
  // Absolution
  /^The Almighty and merciful Lord grant you absolution/,
  /He (?:pardons and absolves|pardoneth and absolveth)/,
  /^May almighty God grant us forgiveness/,
  // Gospel canticles
  /^Blessed be the Lord,? (?:the )?God of Israel/,
  /^My soul (?:magnifies|doth magnify) the Lord/,
  /^Lord, now (?:let your servant|lettest thou thy servant)/,
  // The Apostles' Creed
  /^(the resurrection )of the body/,
  // Compline's closing blessing
  /^The almighty and merciful Lord, Father, Son, and Holy Spirit, bless us/,
];

/** `text` with ✠ at its customary place, or null if it has none. */
export function withCross(text) {
  if (typeof text !== 'string' || text.includes(CROSS)) return null;
  for (const rule of RULES) {
    const match = rule.exec(text);
    if (match) {
      const at = match.index + (match[1] || '').length;
      return `${text.slice(0, at)}${CROSS} ${text.slice(at)}`;
    }
  }
  return null;
}

// The module that holds the office's opening sentence of Scripture. Its
// words change from day to day, so it is found by name, not by its text.
// Compline's module of that name opens with a versicle, a dialogue line,
// which is left unmarked.
const OPENING_SENTENCE = 'Opening Sentence';
const SENTENCE_LINE_TYPES = ['leader', 'reader', 'congregation'];

// Marked only where it opens its section, not as the preces' second versicle.
const ONLY_FIRST = /^O God, make speed to save us/;

const spoken = (line) =>
  SPOKEN_LINE_TYPES.includes(String(line?.line_type || '').trim());

/**
  `lines` of the module named `moduleName`, with the marks that depend on a
  line's place rather than its words, on copies of the lines: the opening
  sentence's first spoken line is marked `cross_first` (the cross goes before
  its first word), and "O God, make speed to save us" after the section's
  first spoken line is marked `no_cross`.
*/
export function markCrossLines(lines, moduleName) {
  if (!Array.isArray(lines)) return lines;
  const first = lines.findIndex(spoken);
  if (first === -1) return lines;
  return lines.map((line, index) => {
    if (
      index === first &&
      moduleName === OPENING_SENTENCE &&
      SENTENCE_LINE_TYPES.includes(String(line?.line_type || '').trim())
    ) {
      return { ...line, cross_first: true };
    }
    if (index > first && ONLY_FIRST.test(String(line?.content ?? ''))) {
      return { ...line, no_cross: true };
    }
    return line;
  });
}

/** A spoken line's words with ✠ where it belongs (null if it has none). */
export function lineWithCross(line) {
  const content = line?.content ?? '';
  const type = String(line?.line_type || '').trim();
  if (!SPOKEN_LINE_TYPES.includes(type) || line?.no_cross) return null;
  if (line?.cross_first && typeof content === 'string' && content) {
    return content.includes(CROSS) ? null : `${CROSS} ${content}`;
  }
  return withCross(content);
}

/** A line's words as shown: with ✠ where it belongs, when the reader wants it. */
export function shownContent(line) {
  const content = line?.content ?? '';
  if (!displayState.signOfTheCross) return content;
  return lineWithCross(line) ?? content;
}
