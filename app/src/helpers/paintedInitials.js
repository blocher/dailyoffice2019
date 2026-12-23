/*
  Which painted initial opens which title. The pictures come from a psalter,
  the Lewis Psalter (scripts/make-psalm-initials.py), which has most of the
  canticles after the psalms.
*/
import initials from '@/data/psalmInitials.json';

// By the canticle's Latin name, in small letters and without its commas. A
// canticle that is a psalm has the psalm's picture.
const CANTICLES = {
  // Painted for these words
  benedicite: 'benedicite',
  'benedicite omnia opera domini': 'benedicite',
  benedictus: 'benedictus',
  'cantate domino': '98',
  'cantemus domino': 'cantemus-domino',
  'deus misereatur': '67',
  magnificat: 'magnificat',
  'nunc dimittis': 'nunc-dimittis',
  'te deum laudamus': 'te-deum',
  venite: '95',
  // Painted for the same song, or the same opening words: Psalm 66 begins
  // "Jubilate Deo" too, and Psalm 100's own initial was never painted.
  'benedictus es domine': 'benedicite',
  jubilate: '66',
  'kyrie pantokrator': 'kyrie',
  // The right letter, from another text that suits: a prophet, Christ
  // enthroned, the Father and the Son, and the Trinity.
  'ecce deus': 'ego-dixi',
  'quaerite dominum': 'quicumque',
  'magna et mirabilia': '89',
  'dignus es': '110',
};

/** The picture for a canticle's Latin name, or null. */
export function canticlePicture(latinName) {
  const name = String(latinName || '')
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .trim();
  return CANTICLES[name] || null;
}

/**
 * A picture's details, or null if it can't open this title: the picture
 * stands for the title's first letter, so it must be that one.
 */
export function paintedInitial(picture, title) {
  const found = initials[picture];
  return found && found.letter === title?.[0] ? found : null;
}

const PSALM_HEADING = /^(?:Psalm|Salmo|詩篇) (\d+)(?::|$)/;

// What ends the text that may stand beside a painted initial: the blank line
// before the Gloria Patri, a citation, the next title, or a block of HTML.
const ENDS_TEXT = ['heading', 'spacer', 'citation', 'html', 'audio'];

/**
 * Name the picture for each Latin title among an office's lines: a canticle's
 * heading, and the subheading right after "Psalm 23". Such a title and the
 * text under it are marked `beside`, since they stand beside the picture.
 */
export function markPaintedTitles(lines) {
  let beside = false;
  return lines.map((line, index) => {
    let picture = null;
    if (line.line_type === 'heading') {
      picture = canticlePicture(line.content);
    } else if (
      line.line_type === 'subheading' &&
      line.content &&
      lines[index - 1]?.line_type === 'heading'
    ) {
      picture = PSALM_HEADING.exec(lines[index - 1].content)?.[1];
    }
    if (paintedInitial(picture, line.content)) beside = true;
    else if (ENDS_TEXT.includes(line.line_type)) beside = false;
    return {
      ...line,
      ...(picture && { picture }),
      ...(beside && { beside }),
    };
  });
}
