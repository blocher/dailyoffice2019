import { mergeOrganNotes, strike } from './organ';
// Sounding pitches in the office, all in G major. Negative values
// mark a recitation. The sample illustrates pitch, not the free rhythm of
// sung speech.
import { shallowRef } from 'vue';
import { pattern, pitches } from './repertoire';
const song = (id) => pitches(pattern(id));
const shift = (notes, amount) =>
  notes.map((n) => (n ? Math.sign(n) * (Math.abs(n) + amount) : 0));
// Responses previously written with no key signature move up a fifth to G.
const toCommon = (notes) => shift(notes, 7);
const pre = [
  [[-67], [-67, 69, 66, 67]],
  [
    [67, -67, 69, -67],
    [-67, 64, 66, -67],
  ],
  [[-67], [-67, 69, 71, -67, 0, 66, 67]],
  [
    [-67, 69],
    [-67, 66, -67],
  ],
];
const kyrie = [67, 69, 71, 69, 67, 66, 67];
export const tunes = {
  merbecke: [-67, 64, 66],
  mag: song('mag'),
  nunc: song('nunc'),
  phos: song('phos'),
  champneys: song('champneys'),
  rise: shift([-65, 67], 2),
  fall: shift([-65, 62], 2),
  'easter-call': [-67, 0, -67, 64, 66],
  'easter-reply': [-67, 0, 67, 69, 66, 67],
  'call-easter': [-67, 64, 66, 0, -67],
  'reply-easter': [67, 69, 66, 67, 0, -67],
  simple: shift([-65, 67, 0, -65, 62], 2),
  venite: song('venite'),

  father: [-64],
  unison: [-67],
  amen: [-67],
  pray: toCommon([69, 67, 69]),
  'sal-pray': [-67],
  'grace-leader': [-67, 71, 69, 67],
  grace: [-67, 71, 69, 67],
  kyrie: [...kyrie, 0, 69, 71, 72, 71, 69, 67, 69, 0, ...kyrie],
};
function pair(id, [call, answer]) {
  tunes[id + '-book'] = answer;
  tunes[id + '-leader'] = call;
}
pre.forEach((notes, i) => pair('pre' + (i + 1), notes));

pair('hear', [toCommon([-69, 67, 69]), toCommon([-69, 67, 69])]);
pair('sal', [[64, -67], [-67]]);
pair('dismiss', [
  [-67, 64, 66],
  [67, 69, 66, 67],
]);
import { phrase, sampleRate, sing } from './localSinger';
import { targetFor } from './noteMap';
export function normaliseInstrument(value) {
  return value === 'local' ? 'local' : 'organ';
}
export const instrument = shallowRef('organ');
try {
  const saved = window.localStorage.getItem('chantInstrument');
  instrument.value = normaliseInstrument(saved);
} catch {
  /* Storage may be unavailable. */
}
export function changeInstrument(value) {
  if (!['local', 'organ'].includes(value)) return;
  stop();
  const next = normaliseInstrument(value);
  instrument.value = next;
  try {
    window.localStorage.setItem('chantInstrument', next);
  } catch {
    /* Storage may be unavailable. */
  }
}
let generation = 0;
import { transpose } from './pitch';
import { watch } from 'vue';
watch(transpose, stop, { flush: 'sync' });
export const playing = shallowRef(null);
// The displayed word currently sounding: { id, start, end } in line content.
export const activeWord = shallowRef(null);
// The staff note currently sounding: { owner, group, note }.
export const activeNote = shallowRef(null);
let context,
  nodes = [],
  cueFrame = 0;
function clearHighlight() {
  if (cueFrame) globalThis.cancelAnimationFrame(cueFrame);
  cueFrame = 0;
  activeWord.value = null;
  activeNote.value = null;
}
export function stop() {
  generation++;
  playing.value = null;
  clearHighlight();
  for (const osc of nodes) {
    osc.onended = null;
    osc.stop();
  }
  nodes = [];
}
function mapWord(line, word) {
  for (const span of line.rowSpans || []) {
    if (!span.id || word.end <= span.localStart || word.start >= span.localEnd)
      continue;
    const from = Math.max(word.start, span.localStart);
    const to = Math.min(word.end, span.localEnd);
    if (to <= from) continue;
    return {
      id: span.id,
      start: span.rowStart + from - span.localStart,
      end: span.rowStart + to - span.localStart,
    };
  }
  return null;
}
// Turn the words and their underlay into organ notes and word cues, using
// the same phrase timing as the on-device voice. Notes of equal sounding
// pitch are merged across syllable boundaries; real pauses stay silent.
export function buildPlan(lines, offset, pad) {
  const cues = [],
    noteCues = [],
    raw = [];
  let time = 0;
  const count = lines.length;
  for (const [index, line] of lines.entries()) {
    const events = phrase(line.text, line.notes, offset, line);
    let total = 0;
    const vowels = [];
    const noteStart = noteCues.length;
    for (const event of events) {
      const at = time + event.at;
      if (event.vowel) {
        vowels.push({ at, midi: event.midi });
        const noteTarget = targetFor(event.source, line.noteMap);
        if (noteTarget) noteCues.push({ time: at, target: noteTarget });
        if (!event.joined && event.word) {
          const target = mapWord(line, event.word);
          if (target) cues.push({ time: at, ...target });
        }
      }
      total += event.size;
    }
    const lineEnd = time + total / sampleRate;
    // Hold the sounding pitch across the whole phrase: consonants before the
    // first vowel take its pitch, and pitch changes happen at vowel onsets
    // (including a second pitch inside a slur).
    if (vowels.length) {
      let start = time,
        midi = vowels[0].midi;
      for (const vowel of vowels.slice(1)) {
        if (vowel.midi !== midi) {
          raw.push({ midi, start, end: vowel.at });
          start = vowel.at;
          midi = vowel.midi;
        }
      }
      raw.push({ midi, start, end: lineEnd });
    }
    if (noteCues.length > noteStart)
      noteCues.push({ time: lineEnd, target: null });
    time =
      lineEnd + pad / sampleRate + (index % 2 || count === 3 ? 0.32 : 0.11);
  }
  return { cues, notes: mergeOrganNotes(raw), noteCues, end: time };
}
function startCues(cues, end, token, base, noteCues = [], owner = null) {
  clearHighlight();
  if (!cues.length && !noteCues.length) return;
  let index = -1,
    noteIndex = -1;
  const stopAt = base + end;
  const tick = () => {
    if (token !== generation) return;
    const now = context.currentTime;
    if (now > stopAt) {
      activeWord.value = null;
      activeNote.value = null;
      cueFrame = 0;
      return;
    }
    while (index + 1 < cues.length && base + cues[index + 1].time <= now)
      index++;
    if (index >= 0) {
      const cue = cues[index],
        current = activeWord.value;
      if (
        !current ||
        current.id !== cue.id ||
        current.start !== cue.start ||
        current.end !== cue.end
      )
        activeWord.value = { id: cue.id, start: cue.start, end: cue.end };
    }
    while (
      noteIndex + 1 < noteCues.length &&
      base + noteCues[noteIndex + 1].time <= now
    )
      noteIndex++;
    if (noteIndex >= 0) {
      const target = noteCues[noteIndex].target,
        current = activeNote.value;
      if (!target) {
        if (current) activeNote.value = null;
      } else if (
        !current ||
        current.owner !== owner ||
        current.group !== target.group ||
        current.note !== target.note
      ) {
        activeNote.value = {
          owner,
          group: target.group,
          note: target.note,
        };
      }
    }
    cueFrame = globalThis.requestAnimationFrame(tick);
  };
  cueFrame = globalThis.requestAnimationFrame(tick);
}
export async function preview(id, owner, melody = tunes[id], localLines) {
  const wasPlaying = playing.value === owner;
  stop();
  if (wasPlaying) return;
  const token = generation;
  playing.value = owner;
  try {
    context ||= new (window.AudioContext || window.webkitAudioContext)();
    const offset = transpose.value;
    if (localLines?.length) {
      if (instrument.value === 'local') {
        await context.resume();
        if (token !== generation) return;
        const base = context.currentTime + 0.07;
        const plan = buildPlan(localLines, offset + 12, 1600);
        startCues(plan.cues, plan.end, token, base, plan.noteCues, owner);
        sing(
          context,
          localLines,
          offset,
          nodes,
          () => token === generation,
          () => {
            if (token === generation) {
              playing.value = null;
              clearHighlight();
            }
          },
          base
        );
        return;
      }
      // Organ: follow the pointed syllables, holding repeated pitches.
      const plan = buildPlan(localLines, offset + 12, 0);
      if (plan.notes.length) {
        await context.resume();
        if (token !== generation) return;
        const base = context.currentTime + 0.06;
        for (const note of plan.notes) {
          if (!note.midi) continue;
          nodes.push(
            strike(
              context,
              context.destination,
              Math.abs(note.midi),
              base + note.start,
              note.end - note.start
            )
          );
        }
        if (nodes.length) {
          nodes.at(-1).onended = () => {
            if (token === generation) {
              playing.value = null;
              clearHighlight();
              nodes = [];
            }
          };
          startCues(plan.cues, plan.end, token, base, plan.noteCues, owner);
          return;
        }
      }
    }
    // Fallback for a melody without syllable data: play its notes in order.
    const notes = melody.map((n) => Math.sign(n) * (Math.abs(n) + offset));
    await context.resume();
    if (token !== generation) return;
    const base = context.currentTime + 0.08;
    let t = base;
    const raw = [];
    notes.forEach((note, i) => {
      if (!note) {
        t += 0.28;
        return;
      }
      const length = note < 0 ? 1.05 : !notes[i + 1] ? 0.72 : 0.42;
      raw.push({ midi: Math.abs(note), start: t, end: t + length });
      t += length;
    });
    const merged = mergeOrganNotes(raw);
    for (const note of merged)
      nodes.push(
        strike(
          context,
          context.destination,
          note.midi,
          note.start,
          note.end - note.start
        )
      );
    if (!nodes.length) {
      if (token === generation) playing.value = null;
      return;
    }
    nodes.at(-1).onended = () => {
      if (token === generation) {
        playing.value = null;
        clearHighlight();
        nodes = [];
      }
    };
  } catch (e) {
    if (token !== generation) return;
    stop();
    throw e;
  }
}
