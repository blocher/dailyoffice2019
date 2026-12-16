// Each group is one syllable. The first pitch of a half is its recitation.
// ! marks a departure or accent, ? an optional pitch, n a natural.
export const songs = [
  ['Venite', 'venite'],
  ['Jubilate', 'jubilate'],
  ['Pascha nostrum', 'paschanostrum'],
  ['Phos hilaron', 'phoshilaron'],
  ['Te Deum laudamus', 'tedeum'],
  ['Benedictus es, Domine', 'benedictusesdomine'],
  ['Benedictus', 'benedictus'],
  ['Magnificat', 'magnificat'],
  ['Nunc dimittis', 'nuncdimittis'],
  ['Magna et mirabilia', 'magnaetmirabilia'],
  ['Surge, illuminare', 'surgeilluminare'],
  ['Kyrie Pantokrator', 'kyriepantokrator'],
  ['Quaerite Dominum', 'quaeritedominum'],
  ['Cantemus Domino', 'cantemusdomino'],
  ['Dignus es', 'dignuses'],
  ['Cantate Domino', 'cantatedomino'],
  ['Ecce, Deus', 'eccedeus'],
  ['Deus misereatur', 'deusmisereatur'],
  ['Benedicite, omnia opera Domini', 'benedicite'],
  ['Gloria in excelsis', 'gloriainexcelsis'],
];
export const books = { mixed: 'Historic settings', plainsong: 'Plainsong' };
// Cadences from the Gregorian models in site/psalter/chant/tones.py
// (_TONE_SOURCES, without intonations). Optional returns accommodate speech.
export const catalog = {
  venite: ['1916 · C6 Goodson', 0, 'G !c B A', 'A !d c c B c'],
  mag: ['1916 · C30 Elvey', -2, 'B !d c B', 'G !A B B A B'],
  nunc: ['1916 · C54 Anonymous', -1, 'F !A B c', 'B !G F F E F'],
  champneys: ['1916 · C26 Champneys', 1, 'B !G c A', 'd !c A G F G'],
  phos: ['1917 · Sebaste · Stainer adapted', -3, 'G !A B G', 'c !B E G F F'],
  'I.g': ['Tone I.g', -1, 'A !B ?A !G A', 'A !G F !GA ?G G'],
  'II.D': ['Tone II.D', 1, 'G !A ?G G', 'G !F !D ?E E'],
  'III.b': ['Tone III.b', 0, 'c !d ?c !BA c', 'c !A !c ?c B'],
  'IV.g': ['Tone IV.g', 0, 'A !G A !B ?A A', 'A !A ?G G'],
  'V.a': ['Tone V.a', 0, 'c !d ?c c', 'c !d ?B !c ?A A'],
  'VI.F': ['Tone VI.F', -1, 'A !B ?A !G A', 'A !F GA !G ?F F'],
  'VII.b': ['Tone VII.b', 1, 'A !c ?B !A ?B B', 'A !B ?A !G ?G F'],
  'VIII.G': ['Tone VIII.G', 0, 'c !d ?c c', 'c !B c !A ?G G'],
};
export const psalmModes = Object.keys(catalog).filter((k) => k.includes('.'));
export function cycleTone(number) {
  return psalmModes[(number - 1) % psalmModes.length] || psalmModes[0];
}
export const preferred = {
  venite: 'venite',
  jubilate: 'champneys',
  magnificat: 'mag',
  nuncdimittis: 'nunc',
  phoshilaron: 'phos',
};
// Editorial choices for each song, not attributions to modern editions.
const defaults = {
  venite: 'II.D',
  jubilate: 'VII.b',
  paschanostrum: 'I.g',
  phoshilaron: 'VI.F',
  tedeum: 'VIII.G',
  benedictusesdomine: 'VIII.G',
  benedictus: 'VII.b',
  magnificat: 'VIII.G',
  nuncdimittis: 'IV.g',
  magnaetmirabilia: 'I.g',
  surgeilluminare: 'V.a',
  kyriepantokrator: 'III.b',
  quaeritedominum: 'II.D',
  cantemusdomino: 'I.g',
  dignuses: 'VIII.G',
  cantatedomino: 'VI.F',
  eccedeus: 'III.b',
  deusmisereatur: 'IV.g',
  benedicite: 'IV.g',
  gloriainexcelsis: 'V.a',
};
export function choices(id) {
  return preferred[id] ? [preferred[id], defaults[id]] : [defaults[id]];
}
export function selection(id, options = {}) {
  const pick = options.overrides?.[id];
  return choices(id).includes(pick)
    ? pick
    : options.book === 'plainsong'
      ? defaults[id]
      : choices(id)[0];
}
// Every chant in the edition is shown and sounded in G major (one sharp).
export const COMMON_KEY = 1;
// Diatonic degrees of G major, counted from C4 in the staff steps used by Formula.
const DEGREES = { 0: 0, 2: 1, 4: 2, 6: 3, 7: 4, 9: 5, 11: 6 };
// Chromatic notes that are not in the G-major scale itself.
const ALTERED = {
  1: [0, 'sharp'], // C#
  3: [1, 'sharp'], // D#
  5: [3, 'natural'], // F natural, cancelling the key signature
  8: [4, 'sharp'], // G#
  10: [5, 'sharp'], // A#
};
export function gNote(midi) {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  if (Object.hasOwn(DEGREES, pc)) {
    return { step: (octave - 4) * 7 + DEGREES[pc] };
  }
  const [degree, accidental] = ALTERED[pc];
  return { step: (octave - 4) * 7 + degree, accidental };
}
// Move a melody by the interval between its old key signature and G major,
// choosing an octave that sits comfortably on the staff.
export function shiftToCommon(key, midis) {
  const base = 7 * (COMMON_KEY - key);
  const pick = (low, high) => {
    let best = null;
    for (let octave = -4; octave <= 4; octave++) {
      const shift = base + 12 * octave;
      const lo = Math.min(...midis) + shift,
        hi = Math.max(...midis) + shift;
      if (
        lo >= low &&
        hi <= high &&
        (best === null || Math.abs(shift) < Math.abs(best))
      )
        best = shift;
    }
    return best;
  };
  return pick(60, 76) ?? pick(59, 76) ?? pick(55, 76) ?? base;
}
export function pattern(id) {
  const [name, key, a, b] = catalog[id];
  const raw = (s) =>
    s.split(' ').map((t, i) => ({
      recite: i === 0,
      cue: t.includes('!'),
      optional: t.includes('?'),
      notes: [...t.replace(/[!?n#]/g, '')].map((letter) => {
        const step = 'CDEFGABcd'.indexOf(letter),
          pitch = letter.toUpperCase();
        const delta = t.includes('#')
          ? 1
          : t.includes('n')
            ? 0
            : key > 0
              ? Number('FCG'.slice(0, key).includes(pitch))
              : -Number('BEAD'.slice(0, -key).includes(pitch));
        return { midi: [60, 62, 64, 65, 67, 69, 71, 72, 74][step] + delta };
      }),
    }));
  const halves = [raw(a), raw(b)];
  const midis = halves.flatMap((half) =>
    half.flatMap((group) => group.notes.map((note) => note.midi))
  );
  const shift = shiftToCommon(key, midis);
  const converted = halves.map((half) =>
    half.map((group) => {
      let sharp = false,
        natural = false;
      const notes = group.notes.map((note) => {
        const midi = note.midi + shift;
        const { step, accidental } = gNote(midi);
        if (accidental === 'sharp') sharp = true;
        if (accidental === 'natural') natural = true;
        return { step, midi };
      });
      return { ...group, sharp, natural, notes };
    })
  );
  return { name, key: COMMON_KEY, halves: converted };
}
export function pitches(score) {
  return score.halves.flatMap((h, i) => [
    ...(i ? [0] : []),
    ...h
      .filter((g) => !g.optional)
      .flatMap((g) => g.notes.map((n) => (g.recite ? -n.midi : n.midi))),
  ]);
}
