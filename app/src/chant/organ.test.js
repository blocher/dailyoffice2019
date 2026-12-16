import { it, expect } from 'vitest';
import { loadOrgan, mergeOrganNotes, strike } from './organ';
import {
  activeNote,
  activeWord,
  buildPlan,
  changeInstrument,
  normaliseInstrument,
  preview,
  stop,
} from './player';
import { mapLocalLinesToLayout } from './noteMap';
import { responseScore, staffLayout } from './staffLayout';
import { buildTimeline } from '../helpers/chantPlayer';

const line = (text, notes, id = 'line-1') => ({
  text,
  notes,
  rowSpans: [
    {
      id,
      localStart: 0,
      localEnd: text.length,
      rowStart: 0,
      rowEnd: text.length,
    },
  ],
});

it('merges consecutive equal pitches but keeps rests and changes separate', () => {
  const merged = mergeOrganNotes([
    { midi: 67, start: 0, end: 0.4 },
    { midi: 67, start: 0.4, end: 0.9 },
    { midi: 69, start: 0.9, end: 1.2 },
    { midi: 69, start: 1.5, end: 1.8 },
    { midi: 67, start: 1.8, end: 2.0 },
  ]);
  expect(merged).toEqual([
    { midi: 67, start: 0, end: 0.9 },
    { midi: 69, start: 0.9, end: 1.2 },
    { midi: 69, start: 1.5, end: 1.8 },
    { midi: 67, start: 1.8, end: 2.0 },
  ]);
});

it('synthesizes a soft sustained organ note with attack and release', async () => {
  const calls = { start: [], stop: [], freq: [], ramps: [] };
  const gain = {
    gain: {
      setValueAtTime() {},
      linearRampToValueAtTime(value, time) {
        calls.ramps.push(['attack', value, time]);
      },
      exponentialRampToValueAtTime(value, time) {
        calls.ramps.push(['release', value, time]);
      },
      cancelScheduledValues() {},
      setTargetAtTime() {},
    },
    connect() {},
  };
  const context = {
    currentTime: 0,
    createGain: () => gain,
    createOscillator: () => ({
      type: 'sine',
      frequency: {
        setValueAtTime(value) {
          calls.freq.push(value);
        },
      },
      connect() {},
      start(time) {
        calls.start.push(time);
      },
      stop(time) {
        calls.stop.push(time);
      },
      onended: null,
    }),
  };
  await loadOrgan(context, [67]);
  const voice = strike(context, null, 69, 1, 0.5);
  expect(calls.freq[0]).toBeCloseTo(440);
  expect(calls.start.length).toBeGreaterThan(1);
  expect(calls.start.every((t) => t === 1)).toBe(true);
  expect(
    calls.ramps.some(([kind, , t]) => kind === 'attack' && t > 1 && t < 1.1)
  ).toBe(true);
  expect(
    calls.ramps.some(
      ([kind, value, t]) => kind === 'release' && value === 0.0001 && t > 1.5
    )
  ).toBe(true);
  expect(typeof voice.stop).toBe('function');
  voice.stop(1.2);
  expect(calls.stop.at(-1)).toBeGreaterThan(1.2);
});

it('holds repeated pitches across syllables while highlighting every word', () => {
  const plan = buildPlan([line('Praise the Lord.', [-67, 67, 67])], 12, 0);
  expect(plan.notes).toHaveLength(1);
  expect(plan.notes[0].midi).toBe(67);
  expect(plan.notes[0].end - plan.notes[0].start).toBeGreaterThan(0.5);
  expect(plan.cues).toHaveLength(3);
  expect(plan.cues.map((c) => c.start)).toEqual([0, 7, 11]);
  expect(plan.cues[1].time).toBeGreaterThan(plan.cues[0].time);
  expect(plan.cues[2].time).toBeGreaterThan(plan.cues[1].time);
});

it('changes pitch inside a slur but keeps highlighting on its one syllable', () => {
  const plan = buildPlan([line('Lord', [69, 67])], 12, 0);
  expect(plan.notes).toHaveLength(2);
  expect(plan.notes[0].midi).toBe(69);
  expect(plan.notes[1].midi).toBe(67);
  expect(plan.notes[1].start).toBeCloseTo(plan.notes[0].end, 6);
  expect(plan.cues).toHaveLength(1);
  expect(plan.cues[0].start).toBe(0);
  expect(plan.cues[0].end).toBe(4);
  expect(plan.cues[0].time).toBeLessThan(plan.notes[1].start);
});

it('keeps phrases and transposition aligned without joining across breaks', () => {
  const phrases = [line('Lord', [67], 'line-1'), line('Lord', [67], 'line-2')];
  const plan = buildPlan(phrases, 12, 0);
  expect(plan.notes).toHaveLength(2);
  expect(plan.notes[1].start).toBeGreaterThan(plan.notes[0].end + 0.05);
  expect(plan.cues.map((c) => c.id)).toEqual(['line-1', 'line-2']);
  const shifted = buildPlan(phrases, 19, 0);
  expect(shifted.notes.map((n) => n.midi)).toEqual(
    plan.notes.map((n) => n.midi + 7)
  );
  expect(shifted.cues.map((c) => c.time)).toEqual(plan.cues.map((c) => c.time));
});

it('maps words wrapped across displayed lines back to the right line', () => {
  const wrapped = {
    text: 'Praise the Lord. I will',
    notes: [-67, 67, 67, 67, 67],
    rowSpans: [
      { id: 'a', localStart: 0, localEnd: 16, rowStart: 0, rowEnd: 16 },
      { id: 'b', localStart: 17, localEnd: 23, rowStart: 2, rowEnd: 8 },
    ],
  };
  const plan = buildPlan([wrapped], 12, 0);
  expect(plan.cues.map((c) => c.id)).toEqual(
    expect.arrayContaining(['a', 'b'])
  );
  const b = plan.cues.find((c) => c.id === 'b');
  expect(b.start).toBeGreaterThanOrEqual(2);
});

it('merges repeated psalm pitches but keeps rests between them', () => {
  const timeline = buildTimeline(
    [
      {
        number: 1,
        halves: [
          [
            { t: 'A', p: [67], d: [1] },
            { t: 'B', p: [67], d: [1] },
          ],
          [{ t: 'C', p: [67], d: [1] }],
        ],
      },
      {
        number: 2,
        halves: [[{ t: 'D', p: [67], d: [1] }], []],
      },
    ],
    { pulse: 1, transpose: 0 }
  );
  const merged = mergeOrganNotes(timeline.notes);
  expect(timeline.notes).toHaveLength(4);
  // A and B are joined; the asterisk rest and verse rest break the rest.
  expect(merged.map((n) => [n.start, n.end])).toEqual([
    [0, 2],
    [5, 6],
    [7, 8],
  ]);
});

it('migrates saved piano instrument preferences to organ', () => {
  expect(normaliseInstrument('piano')).toBe('organ');
  expect(normaliseInstrument('organ')).toBe('organ');
  expect(normaliseInstrument('local')).toBe('local');
  expect(normaliseInstrument(null)).toBe('organ');
});

it('keeps highlighting when the AudioContext clock is already past the passage duration', async () => {
  const previousWindow = globalThis.window;
  const previousRAF = globalThis.requestAnimationFrame;
  const previousCancel = globalThis.cancelAnimationFrame;
  let now = 100;
  let frame = null;
  let nextFrame = 0;
  const param = () => ({
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
    setTargetAtTime() {},
  });
  class FakeAudioContext {
    constructor() {
      this.destination = {};
    }
    get currentTime() {
      return now;
    }
    resume() {
      return Promise.resolve();
    }
    createGain() {
      return { gain: param(), connect() {} };
    }
    createOscillator() {
      return {
        frequency: param(),
        connect() {},
        start() {},
        stop() {},
        onended: null,
      };
    }
  }
  globalThis.window = { AudioContext: FakeAudioContext };
  globalThis.requestAnimationFrame = (cb) => {
    frame = cb;
    return ++nextFrame;
  };
  globalThis.cancelAnimationFrame = () => {
    frame = null;
  };
  const [noteMap] = mapLocalLinesToLayout(
    [
      {
        text: 'Amen',
        notes: [-67],
        rowSpans: [
          {
            id: 'row-1',
            localStart: 0,
            localEnd: 4,
            rowStart: 0,
            rowEnd: 4,
          },
        ],
      },
    ],
    staffLayout(responseScore('amen', [-67], 'Amen'))
  );
  const line = [
    {
      text: 'Amen',
      notes: [-67],
      noteMap,
      rowSpans: [
        {
          id: 'row-1',
          localStart: 0,
          localEnd: 4,
          rowStart: 0,
          rowEnd: 4,
        },
      ],
    },
  ];
  try {
    changeInstrument('organ');
    const owner = Symbol('owner');
    await preview('amen', owner, undefined, line);
    now = 100.2;
    const tick = frame;
    expect(tick).toBeTypeOf('function');
    tick();
    expect(activeWord.value).toMatchObject({ id: 'row-1', start: 0, end: 4 });
    expect(activeNote.value).toMatchObject({ owner, group: 0, note: 0 });
    stop();
    expect(activeWord.value).toBeNull();
    expect(activeNote.value).toBeNull();
  } finally {
    stop();
    globalThis.window = previousWindow;
    globalThis.requestAnimationFrame = previousRAF;
    globalThis.cancelAnimationFrame = previousCancel;
  }
});

it('maps shared and repeated pitches to the drawn staff notes', () => {
  const drawing = responseScore('sample', [-67, 67, 67], 'Sample');
  const layout = staffLayout(drawing);
  expect(layout.groups.map((g) => g.half)).toEqual([0, 0, 0]);
  const line = {
    text: 'Praise the Lord.',
    notes: [-67, 67, 67],
    rowSpans: [
      {
        id: 'row-1',
        localStart: 0,
        localEnd: 16,
        rowStart: 0,
        rowEnd: 16,
      },
    ],
  };
  const [noteMap] = mapLocalLinesToLayout([line], layout);
  const plan = buildPlan([{ ...line, noteMap }], 12, 0);
  expect(
    plan.noteCues
      .filter((c) => c.target)
      .map((c) => `${c.target.group}:${c.target.note}`)
  ).toEqual(['0:0', '1:0', '2:0']);
  expect(plan.cues.map((c) => c.start)).toEqual([0, 7, 11]);
});

it('highlights each note of a slur while keeping one word cue', () => {
  const drawing = {
    key: 1,
    halves: [
      [
        { recite: true, notes: [{ step: 4, midi: 67 }] },
        {
          recite: false,
          notes: [
            { step: 5, midi: 69 },
            { step: 3, midi: 67 },
          ],
        },
      ],
    ],
  };
  const layout = staffLayout(drawing);
  const line = {
    text: 'Lord',
    notes: [-67, [69, 67]],
    rowSpans: [
      { id: 'row-1', localStart: 0, localEnd: 4, rowStart: 0, rowEnd: 4 },
    ],
  };
  const [noteMap] = mapLocalLinesToLayout([line], layout);
  const plan = buildPlan([{ ...line, noteMap }], 12, 0);
  expect(plan.cues).toHaveLength(1);
  expect(
    plan.noteCues
      .filter((c) => c.target)
      .map((c) => `${c.target.group}:${c.target.note}`)
  ).toEqual(['0:0', '1:0', '1:1']);
  const shifted = buildPlan([{ ...line, noteMap }], 19, 0);
  expect(shifted.noteCues.map((c) => c.target)).toEqual(
    plan.noteCues.map((c) => c.target)
  );
});

it('selects alternating staff halves and ignores skipped optional notes', () => {
  const drawing = {
    key: 1,
    halves: [
      [
        { recite: true, notes: [{ step: 4, midi: 67 }] },
        { recite: false, optional: true, notes: [{ step: 5, midi: 69 }] },
        { recite: false, notes: [{ step: 2, midi: 64 }] },
      ],
      [
        { recite: true, notes: [{ step: 4, midi: 67 }] },
        { recite: false, notes: [{ step: 1, midi: 62 }] },
      ],
    ],
  };
  const layout = staffLayout(drawing);
  const lines = [
    {
      text: 'Lord',
      notes: [-67, [64]],
      rowSpans: [
        { id: 'a', localStart: 0, localEnd: 4, rowStart: 0, rowEnd: 4 },
      ],
    },
    {
      text: 'Lord',
      notes: [-67, [62]],
      rowSpans: [
        { id: 'b', localStart: 0, localEnd: 4, rowStart: 0, rowEnd: 4 },
      ],
    },
  ];
  const [first, second] = mapLocalLinesToLayout(lines, layout);
  expect(first[0][0]).toMatchObject({ group: 0, note: 0 });
  expect(first[1][0]).toMatchObject({ group: 2, note: 0 });
  expect(second[0][0]).toMatchObject({ group: 3, note: 0 });
  expect(second[1][0]).toMatchObject({ group: 4, note: 0 });
});
