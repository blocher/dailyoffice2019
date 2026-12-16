// English source-filter voice. The pronunciation table contains no audio.
import lexicon from './phones.json' with { type: 'json' };
export const sampleRate = 16000;
// First three resonances (Hz), following the movement of the vowel.
const formants = {
  i: [285, 2260, 3020],
  ɪ: [395, 1950, 2640],
  ɛ: [545, 1840, 2490],
  æ: [685, 1710, 2440],
  ɑ: [730, 1080, 2440],
  ɔ: [535, 835, 2390],
  ʊ: [430, 1095, 2320],
  u: [305, 885, 2230],
  ʌ: [625, 1260, 2370],
  ə: [485, 1470, 2480],
  ɚ: [465, 1330, 1660],
  e: [445, 2010, 2640],
  o: [450, 815, 2300],
  l: [360, 1050, 2700],
  r: [370, 1260, 1600],
  j: [275, 2210, 3060],
  w: [280, 745, 2210],
  m: [250, 1040, 2150],
  n: [270, 1670, 2500],
  ŋ: [290, 1940, 2360],
  b: [225, 840, 2200],
  d: [235, 1710, 2650],
  g: [225, 1890, 2350],
};
const glides = { Y: 'ɑɪ', W: 'ɑʊ', E: 'eɪ', O: 'oʊ', J: 'ɔɪ' };
const vowel = (c) => 'iɪɛæɑɔʊuʌəɚYWEJO'.includes(c);
import { alignDetailed, wordsOf } from './alignment';
function phones(text) {
  return wordsOf(text)
    .map((word) => {
      if (word === 'power' || word === 'powers')
        return word === 'power' ? 'pWɚ' : 'pWɚz';
      const seq = Object.hasOwn(lexicon, word) ? lexicon[word] : null;
      if (!seq) {
        const approx = word
          .replace(/sh/g, 'ʃ')
          .replace(/th/g, 'θ')
          .replace(/ch/g, 'tʃ')
          .replace(/[cq]/g, 'k')
          .replace(/x/g, 'ks')
          .replace(/a/g, 'æ')
          .replace(/e/g, 'ɛ')
          .replace(/[iy]/g, 'ɪ')
          .replace(/o/g, 'ɑ')
          .replace(/u/g, 'ʌ');
        return [...approx].some(vowel) ? approx : approx + 'ə';
      }
      return seq
        .replaceAll('ʔn̩', 'tən')
        .replaceAll('ʲ', '')
        .replaceAll('ɐ', 'ə');
    })
    .join(' ');
}
// Resolve text offsets one word at a time so an extra vowel can never
// move an accent to a different word. Count from the end for suffixes.
export function underlay({ text, notes, anchors = [], pins = [] }) {
  const tokens = phones(text).split(' ');
  const spans = [...text.matchAll(/[a-zᴏʀᴅ]+(?:[’'][a-zᴏʀᴅ]+)?/gi)];
  const targets = anchors.length ? anchors : pins;
  let count = 0;
  const emphasis = new Set(),
    points = [],
    syllables = [];
  for (const [i, m] of spans.entries()) {
    const here = targets.filter(
      (t) => t.at >= m.index && t.at < m.index + m[0].length
    );
    const inside = here.filter((t) => t.at > m.index);
    let n = [...tokens[i]].filter(vowel).length;
    // A contracted pronunciation may need an extra syllable (pow-er).
    while (n < inside.length + 1) {
      tokens[i] = tokens[i].replace(/([^iɪɛæɑɔʊuʌəɚYWEJO]*)$/, 'ə$1');
      n++;
    }
    for (const t of here) {
      const k =
        t.at === m.index
          ? count
          : count + n - inside.length + inside.indexOf(t);
      if (t.accent || t.note !== undefined) emphasis.add(k);
      points.push({ ...t, k });
    }
    for (let s = 0; s < n; s++)
      syllables.push({
        start: m.index,
        end: m.index + m[0].length,
        word: i,
      });
    count += n;
  }
  let groups = [],
    groupSources = [];
  if (anchors.length) {
    let cur = [Math.abs(notes.flat()[0])],
      curSources = [{ entry: 0, note: 0 }],
      j = 0;
    for (let k = 0; k < count; k++) {
      if (points[j]?.k === k) {
        const point = points[j++];
        cur = point.group;
        const entry = point.source ?? 0;
        curSources = cur.map((_, note) => ({ entry, note }));
      }
      groups.push(cur);
      groupSources.push(curSources);
    }
  } else if (points.length) {
    let k = 0,
      n = 0;
    for (const target of [...points, { k: count, note: notes.length }]) {
      if (target.k > k) {
        const slice = notes.slice(n, target.note);
        const segment = slice.length ? slice : [notes[Math.max(0, n - 1)]];
        const offset = slice.length ? n : Math.max(0, n - 1);
        const result = alignDetailed(segment, target.k - k, offset);
        groups.push(...result.groups);
        groupSources.push(...result.sources);
      }
      k = target.k;
      n = target.note;
    }
  } else {
    const result = alignDetailed(notes, count, 0);
    groups = result.groups;
    groupSources = result.sources;
  }
  return { seq: tokens.join(' '), groups, emphasis, syllables, groupSources };
}
export function phrase(text, notes, offset = 0, pointing = {}) {
  const { seq, groups, emphasis, syllables, groupSources } = underlay({
    ...pointing,
    text,
    notes,
  });
  const count = groups.length;
  const held = notes[0] < 0;
  const tail = held ? notes.slice(1) : notes;
  const pitches = groups.map((group) => group.map((n) => n - 12 + offset));
  const events = [];
  let k = 0,
    at = 0;
  for (const c of seq) {
    const v = vowel(c);
    const group = v ? pitches[k] : [pitches[Math.max(0, k - 1)].at(-1)];
    const dur = v
      ? k === count - 1
        ? 0.43
        : emphasis.has(k)
          ? 0.315
          : !held && count === 7
            ? [0.42, 0.19, 0.29, 0.17, 0.16, 0.24][k]
            : k >= count - tail.length
              ? 0.24
              : c === 'ə'
                ? 0.115
                : 0.17
      : c === ' '
        ? 0.033
        : 'pbtdkg'.includes(c)
          ? 0.072
          : 'sʃzʒ'.includes(c)
            ? 0.112
            : 'rwj'.includes(c)
              ? 0.073
              : 0.084;
    const size = Math.round((dur * sampleRate) / (group.length > 1 ? 1.4 : 1));
    const word = v ? syllables[k] : null;
    for (const [j, midi] of group.entries()) {
      events.push({
        c,
        midi,
        joined: j > 0,
        continues: j < group.length - 1,
        size,
        vowel: v,
        syllable: v ? k : null,
        source: v ? groupSources[k]?.[j] || null : null,
        word: word ? { start: word.start, end: word.end } : null,
        at: at / sampleRate,
      });
      at += size;
    }
    if (v) k++;
  }
  return events;
}
const noiseBands = {
  s: 5800,
  z: 5400,
  ʃ: 3100,
  ʒ: 2700,
  f: 4100,
  v: 3500,
  θ: 5000,
  ð: 3900,
  h: 1600,
  t: 4800,
  d: 4100,
  p: 1250,
  b: 1200,
  k: 2500,
  g: 2250,
};
const clamp = (x) => Math.max(0, Math.min(1, x));
export function render(events) {
  const out = new Float32Array(events.reduce((n, e) => n + e.size, 0) + 1600);
  let pos = 0,
    phase = 0,
    hz = 0,
    seed = 123456,
    prev = 0,
    breath = 0;
  const low = [0, 0, 0, 0],
    band = [0, 0, 0, 0],
    coef = [0, 0, 0, 0],
    damp = [0, 0, 0, 0];
  let last = formants.ə;
  for (const { c, midi, size, joined, continues } of events) {
    const glide = glides[c] || c;
    const head = formants[glide[0]] || last,
      end = formants[glide.at(-1)] || head;
    const nasal = 'mnŋ'.includes(c),
      stop = 'pbtdkg'.includes(c);
    const gain = vowel(c)
      ? 1
      : nasal
        ? 0.6
        : 'lrjw'.includes(c)
          ? 0.72
          : 'bdgzvðʒ'.includes(c)
            ? 0.24
            : 0;
    const target = 440 * 2 ** ((midi - 69) / 12);
    hz ||= target;
    const noise = noiseBands[c];
    for (let i = 0; i < size; i++, pos++) {
      const u = i / size,
        attack = clamp(i / 280),
        slide = clamp((u - 0.48) * 2.25);
      if (!(i % 32)) {
        for (let j = 0; j < 4; j++) {
          const f =
            j === 3
              ? noise || 4000
              : last[j] +
                attack * (head[j] - last[j] + slide * (end[j] - head[j]));
          coef[j] = 2 * Math.sin((Math.PI * f) / (2 * sampleRate));
          damp[j] = j === 3 ? 0.35 : Math.min(0.34, [88, 116, 160][j] / f);
        }
      }
      hz += (target - hz) * 0.006;
      phase += hz / sampleRate;
      if (phase >= 1) phase--;
      const pulse =
        phase < 0.47
          ? Math.sin((Math.PI * phase) / 0.47)
          : phase < 0.57
            ? -1.8 * Math.sin((Math.PI * (phase - 0.47)) / 0.1)
            : 0;
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const random = seed / 2147483648;
      const amp =
        gain *
        clamp(Math.min(joined ? 175 : i, continues ? 175 : size - i) / 175);
      const excitation = amp * (pulse + 0.012 * random);
      const hiss = noise
        ? random *
          (stop
            ? u > 0.73
              ? 0.36
              : 0
            : c === 'h'
              ? 0.11
              : 'fvθð'.includes(c)
                ? 0.16
                : 0.32) *
          clamp(Math.min(i, size - i) / 100)
        : 0;
      let val = 0;
      for (let j = 0; j < 4; j++) {
        const drive = j === 3 ? hiss : excitation;
        for (let q = 0; q < 2; q++) {
          low[j] += coef[j] * band[j];
          band[j] += coef[j] * (drive - low[j] - damp[j] * band[j]);
        }
        val +=
          band[j] *
          damp[j] *
          (j === 0 ? 1 : j === 1 ? 1.0 : j === 2 ? 0.68 : 1);
      }
      breath = 0.95 * breath + 0.05 * val;
      prev = 0.25 * prev + 0.75 * (val - breath);
      out[pos] = Math.tanh(prev * 1.36);
    }
    last = end;
  }
  return out;
}

// Keep just two half-verses of PCM in memory, including for long psalms.
export function sing(context, lines, offset, nodes, active, done, startAt) {
  const queue = lines.map((line) =>
    phrase(line.text, line.notes, offset, line)
  );
  let index = 0,
    time = startAt ?? context.currentTime + 0.07;
  function schedule() {
    if (!active() || index >= queue.length) return;
    const i = index++;
    const samples = render(queue[i]);
    const buffer = context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    const src = context.createBufferSource();
    src.buffer = buffer;
    src.connect(context.destination);
    src.onended = () => {
      if (!active()) return;
      nodes.splice(nodes.indexOf(src), 1);
      if (i === queue.length - 1) done();
      else schedule();
    };
    time = Math.max(time, context.currentTime + 0.015);
    src.start(time);
    nodes.push(src);
    time += buffer.duration + (i % 2 || queue.length === 3 ? 0.32 : 0.11);
  }
  schedule();
  schedule();
}
