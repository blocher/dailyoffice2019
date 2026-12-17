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
  Nicholas Alford, ROCOR Western Rite, 2016, following the English Use); and
  the "Manual of Catholic Worship" (Morehouse, 1934). In contemporary and
  traditional language:

  - the opening versicles: "O Lord, open our lips" (a small cross on the
    lips) and "O God, make speed to save us";
  - Compline's "Our help is in the Name of the Lord";
  - the absolution pronounced by a priest, in either form, and Compline's.
    The form for a lay officiant ("Grant to your faithful people ... pardon
    and peace") is a prayer, not an absolution, so it has none; its words are
    also a Sunday collect;
  - the Gospel canticles: the Benedictus, Magnificat and Nunc dimittis, at
    their first words;
  - the Apostles' Creed, at "and the life everlasting";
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

// Each rule finds the place for the mark: the start of the match.
export const RULES = [
  // Opening versicles
  /^O Lord, open (?:thou )?our lips/,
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
  /^and the life everlasting/,
  // Compline's closing blessing
  /^The almighty and merciful Lord, Father, Son, and Holy Spirit, bless us/,
];

/** `text` with ✠ at its customary place, or null if it has none. */
export function withCross(text) {
  if (typeof text !== 'string' || text.includes(CROSS)) return null;
  for (const rule of RULES) {
    const match = rule.exec(text);
    if (match) {
      return `${text.slice(0, match.index)}${CROSS} ${text.slice(match.index)}`;
    }
  }
  return null;
}

/** A line's words as shown: with ✠ where it belongs, when the reader wants it. */
export function shownContent(line) {
  const content = line?.content ?? '';
  if (!displayState.signOfTheCross) return content;
  const type = String(line?.line_type || '').trim();
  if (!SPOKEN_LINE_TYPES.includes(type)) return content;
  return withCross(content) ?? content;
}
