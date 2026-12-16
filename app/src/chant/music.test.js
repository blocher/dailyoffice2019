import { expect, it } from 'vitest';
import { prepare } from './music';
import { tunes } from './player';
const modules = [
  {
    name: 'Preces',
    lines: [
      { line_type: 'leader_dialogue', content: 'O Lord, open our lips;' },
      {
        line_type: 'congregation_dialogue',
        content: 'And our mouth shall proclaim your praise.',
      },
    ],
  },
];
it('keeps the words and attaches the score to the correct speaker', () => {
  const people = prepare(modules, 'book')[0].lines;
  const leader = prepare(modules, 'leader')[0].lines;
  expect(people[0].score).toBeUndefined();
  expect(people[1].score).toBe('pre1-book');
  expect(leader[0].score).toBe('pre1-leader');
  expect(leader[1].score).toBe('pre1-book');
  expect(tunes['pre1-leader']).toEqual([-67]);
  expect(people.map((x) => x.content)).toEqual(leader.map((x) => x.content));
  expect(modules[0].lines[1].score).toBeUndefined();
});
it('points both halves and repeats the Simple Tone at a new psalm', () => {
  const ps = [
    {
      name: 'Psalms',
      lines: [1, 2].flatMap((n) => [
        { line_type: 'heading', content: 'Psalm ' + n },
        {
          line_type: 'leader',
          preface: 1,
          content: 'Awake, my soul; awake, lute and harp; *',
        },
        { line_type: 'leader', content: 'I myself will awaken the dawn.' },
      ]),
    },
  ];
  const rows = prepare(ps, 'book')[0].lines;
  expect(rows.filter((l) => l.score === 'simple')).toHaveLength(2);
  expect(
    rows
      .filter((l) => l.marks)
      .map((l) => l.content.slice(l.marks[0].start, l.marks[0].end))
  ).toEqual(['harp', 'dawn', 'harp', 'dawn']);
  expect(tunes.simple).toEqual([-67, 69, 0, -67, 64]);
});
it('points the short prayers and keeps the invitation in the officiant score only', () => {
  const lines = [
    'O Lord, hear our prayer',
    'And let our cry come to you.',
    'Let us pray.',
  ].map((content, i) => ({
    content,
    line_type: i === 1 ? 'congregation_dialogue' : 'leader_dialogue',
  }));
  const read = (role) =>
    prepare([{ name: 'The Prayers', lines }], role)[0].lines;
  const full = read('leader'),
    people = read('book');
  expect(full.map((l) => l.score)).toEqual([
    'hear-leader',
    'hear-book',
    'pray',
  ]);
  expect(people.map((l) => l.score)).toEqual([
    undefined,
    'hear-book',
    undefined,
  ]);
  expect(people.map((l) => l.content)).toEqual([
    'O Lord, hear our prayer',
    'And let our cry come to you.',
    'Let us pray.',
  ]);
  expect(
    full.map((l) => l.content.slice(l.marks[0].start, l.marks[0].end))
  ).toEqual(['our', 'to', 'us']);
  expect(tunes['hear-leader']).toEqual([-76, 74, 76]);
  expect(tunes['hear-book']).toEqual([-76, 74, 76]);
  expect(tunes.pray).toEqual([76, 74, 76]);
});
it('keeps the salutation, answer and invitation separate', () => {
  const lines = [
    'The Lord be with you.',
    'And with your spirit.',
    'Let us pray.',
  ].map((content, i) => ({
    content,
    line_type: i === 1 ? 'congregation_dialogue' : 'leader_dialogue',
  }));
  const scores = (role) =>
    prepare([{ name: 'Prayers', lines }], role)[0].lines.map((l) => l.score);
  expect(scores('leader')).toEqual(['sal-leader', 'sal-book', 'sal-pray']);
  expect(scores('book')).toEqual([undefined, 'sal-book', undefined]);
  expect(tunes['sal-book']).toEqual([-67]);
});
it('groups only a complete Kyrie and retains the three line identities', () => {
  const lines = ['Lord', 'Christ', 'Lord'].map((word, id) => ({
    id,
    line_type: id === 1 ? 'congregation' : 'leader',
    content: word + ', have mercy upon us.',
  }));
  const people = prepare([{ name: 'Prayers', lines }], 'book')[0].lines;
  expect(people.map((l) => l.content)).toEqual(lines.map((l) => l.content));
  expect(people.map((l) => l.kyrieLines?.length)).toEqual([
    undefined,
    1,
    undefined,
  ]);
  expect(people[1].kyrieLines[0].strain).toBe(1);
  const rows = prepare([{ name: 'Prayers', lines }], 'leader')[0].lines;
  expect(rows.filter((l) => !l.inKyrie)).toHaveLength(1);
  expect(rows[0].kyrieLines).toEqual(lines);
  expect(tunes.kyrie.filter(Boolean)).toHaveLength(21);
  expect(
    prepare([{ name: 'Prayers', lines: lines.slice(0, 2) }], 'leader')[0]
      .lines[0].kyrieLines
  ).toBeUndefined();
});
it('uses one recitation for the Lord’s Prayer without affecting later prayers', () => {
  for (const content of [
    'Our Father, who art in heaven,',
    'Our Father in heaven,',
  ]) {
    const lines = [
      content,
      'for ever and ever. Amen.',
      '',
      'Another prayer.',
    ].map((content, i) => ({
      line_type: i === 2 ? 'spacer' : 'congregation',
      content,
    }));
    const result = prepare([{ name: 'Prayers', lines }], 'book')[0].lines;
    expect(tunes.father).toEqual([-64]);
    expect(result[0].marks[0]).toMatchObject({ start: 0, end: 3 });
    expect(result[1].marks[0].recite).toBe(true);
    expect(result[3].sung).toBeUndefined();
  }
});
it('cues both Gloria changes before the seasonal Alleluia', () => {
  const lines = [
    {
      line_type: 'leader_dialogue',
      content:
        'Glory be to the Father, and to the Son, and to the Holy Spirit;',
    },
    {
      line_type: 'congregation_dialogue',
      content:
        'As it was in the beginning, is now, and ever shall be, world without end. Amen. Alleluia.',
    },
  ];
  const [call, reply] = prepare([{ name: 'Preces', lines }], 'leader')[0].lines;
  expect(call.marks).toHaveLength(1);
  expect(reply.marks.map((m) => reply.content.slice(m.start, m.end))).toEqual([
    'shall',
    'A',
  ]);
});
import endings from './endings.json';

import { changePitch, transpose } from './pitch';
it('keeps the Goodson reattack and accounts for every cadential note', () => {
  expect(tunes.venite).toEqual([-62, 67, 66, 64, 0, -64, 69, 67, 67, 66, 67]);
  for (const key of ['venite', 'mag', 'nunc', 'phos']) {
    const notes = tunes[key],
      split = notes.indexOf(0);
    endings[key].forEach((groups, i) => {
      const cadence = i % 2 ? notes.slice(split + 2) : notes.slice(1, split);
      expect(
        groups.reduce((n, g) => n + (g.startsWith('*') ? 2 : 1), 0)
      ).toEqual(cadence.length);
    });
  }
});
it('preserves the engraving when changing playback pitch', () => {
  const copy = [...tunes.venite];
  changePitch(-7);
  expect(transpose.value).toBe(-7);
  expect(tunes.venite).toEqual(copy);
  changePitch(0);
});
it('keeps both Easter dismissal orders and labels their acclamations', () => {
  for (const before of [true, false]) {
    const lines = ['Let us bless the Lord.', 'Thanks be to God.'].map(
      (s, i) => ({
        line_type: i ? 'congregation_dialogue' : 'leader_dialogue',
        content: before
          ? 'Alleluia, alleluia. ' + s
          : s + ' Alleluia. Alleluia.',
      })
    );
    const out = prepare([{ name: 'Dismissal', lines }], 'leader')[0].lines;
    for (const row of out) {
      expect(tunes[row.score]).toBeDefined();
      expect(row.marks).toHaveLength(2);
    }
  }
});
it('sets the evening songs independently from the psalms in both roles', () => {
  const cases = [
    ['Magnificat', 'My soul magnifies the Lord, *', 'mag', 'fies'],
    [
      'Nunc Dimittis',
      'Lord, now let your servant depart in peace, *',
      'nunc',
      'part',
    ],
    [
      'Phos Hilaron',
      'pure brightness of the everliving Father in heaven, *',
      'phos',
      'in',
    ],
    [
      'Jubilate',
      'O be joyful in the Lord, all you lands; *',
      'champneys',
      'all',
    ],
  ];
  for (const role of ['leader', 'book'])
    for (const [title, content, score, cue] of cases) {
      const row = prepare(
        [
          {
            name: 'First Canticle',
            lines: [
              { line_type: 'heading', content: title },
              { line_type: 'congregation', content },
            ],
          },
        ],
        role
      )[0].lines[1];
      expect(row.score).toBe(score);
      expect(content.slice(row.marks[0].start, row.marks[0].end)).toBe(cue);
    }
});
it('keeps both suffrage roles on the Preces reciting pitch and preserves the intervals', () => {
  expect(tunes.merbecke).toEqual([tunes['pre1-leader'][0], 64, 66]);
  expect(tunes.merbecke.map(Math.abs)).toEqual([72, 69, 71].map((n) => n - 5));
});
import {
  songs,
  choices,
  books,
  selection,
  pattern,
  pitches,
  cycleTone,
  catalog,
} from './repertoire';
it('keeps the original pitches in the new notation', () => {
  for (const key of ['mag', 'nunc', 'phos', 'venite', 'champneys'])
    expect(pitches(pattern(key))).toEqual(tunes[key]);
});
it('sets every song from every book and respects individual overrides', () => {
  for (const book of Object.keys(books))
    for (const [, id] of songs) {
      const key = selection(id, { book });
      expect(catalog[key]).toBeDefined();
      expect(choices(id)).toContain(key);
      for (const valid of choices(id))
        expect(selection(id, { book, overrides: { [id]: valid } })).toBe(valid);
      if (id !== 'magnificat')
        expect(selection(id, { book, overrides: { [id]: 'mag' } })).toBe(key);
    }
  expect(cycleTone(109)).toBe('V.a');
  expect(cycleTone(119)).toBe('VII.b');
  expect(cycleTone(1)).toBe('I.g');
});
it('ties short sung syllables to the same slurs in the staff and preserves the pitches', () => {
  const lines = ['Praise God *', 'sing praise.'].map((content) => ({
    content,
    line_type: 'congregation',
  }));
  for (const [title, id] of songs)
    for (const key of choices(id)) {
      const result = prepare([{ name: title, lines }], 'book', {
        overrides: { [id]: key },
      })[0].lines;
      const score = result[0].formula;
      expect(pitches(score)).toEqual(pitches(pattern(key)));
      result.forEach((line, i) => {
        expect(line.marks.filter((m) => m.slur)).toHaveLength(
          score.halves[i].filter((g) => g.notes.length > 1).length
        );
        expect(line.marks[0].accent).toBe(true);
      });
    }
});
