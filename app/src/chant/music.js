import { cues } from './staffLayout';

import words from './syllables.txt?raw';
import endings from './endings.json';
const dict = new Map(
  words
    .trim()
    .split(/\s+/)
    .map((w) => [w.replaceAll('-', ''), w.split('-').pop()])
);
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/ᴏ/g, 'o')
    .replace(/ʀ/g, 'r')
    .replace(/ᴅ/g, 'd')
    .replace(/[^a-z]/g, '');
function mark(line, groups) {
  // Seasonal acclamations follow the cadence and do not change its anchor.
  const text =
    groups.length > 1
      ? line.content.replace(/(?:[\s.,;!]*alleluia[\s.,;!]*)+$/i, '')
      : line.content;
  const letters = [...text.matchAll(/[a-zᴏʀᴅ]/gi)];
  const tail = groups.join('').replace(/[+*]/g, '');
  if (!normalize(text).endsWith(tail) || letters.length < tail.length) return;
  let at = letters.length - tail.length;
  line.marks = [];
  line.pointing = [];
  for (const [i, g] of groups.entries()) {
    const n = g.replace(/[+*]/g, '').length;
    line.pointing.push(letters[at].index);
    if (!i || /[+*]/.test(g))
      line.marks.push({
        start: letters[at].index,
        end: letters[at + n - 1].index + 1,
        accent: i === 0,
        slur: g.startsWith('*'),
        same: g.includes('+'),
      });
    at += n;
  }
}
function entry(line) {
  const first = line.content.match(/[a-zᴏʀᴅ]+/i);
  if (!first) return;
  const syllable = /^glory$/i.test(first[0]) ? 'Glo' : first[0];
  line.marks = [
    { start: first.index, end: first.index + syllable.length, accent: true },
  ];
}
for (const w of 'al-le-lu-ia re-gard-ed hand-maid-en bless-ed gen-er-a-tions sal-va-tion gen-tiles ev-er'.split(
  ' '
))
  dict.set(w.replaceAll('-', ''), w.split('-').pop());
function simple(line) {
  const word = normalize(
    line.content.match(/[a-zᴏʀᴅ]+(?:[’']s)?(?=[^a-zᴏʀᴅ]*$)/i)?.[0] || ''
  );
  if (!word) return;
  const base =
    word.endsWith('s') && /[’']s\W*$/i.test(line.content)
      ? word.slice(0, -1)
      : word;
  mark(line, [(dict.get(base) || base) + word.slice(base.length)]);
}
const pairs = [
  ['olordopenourlips', 'pre1', '', 'claim your praise'],
  ['ogodmakespeedtosaveus', 'pre2', 'speed to save us', 'haste to help us'],
  ['glorybetothefather', 'pre3', '', 'shall be world without end amen'],
  ['praisethelord', 'pre4', 'lord', 'name be praised'],
  ['thelordbewithyou', 'sal', 'lord be with you', ''],
  ['letusblessthelord', 'dismiss', 'the lord', 'thanks be to god'],
];
// Matins, 1550, "O Lord save the King" and its answer. Apply one
// cadential model to both sets of suffrages, including new petitions.
const suffixes = [
  'on us',
  'va tion',
  'ern us',
  'and truth',
  'eous ness',
  'with joy',
  'peo ple',
  'i tance',
  'o lord',
  'pow er',
  'got ten',
  'a way',
  'o god',
  'from us',
  'peace ful',
  'good will',
  'fen ses',
  'whole world',
  'of christ',
  'to christ',
];
function suffrage(row) {
  row.score = 'merbecke';
  const text = normalize(row.content);
  const tail = suffixes.find((t) => text.endsWith(t.replace(' ', '')));
  if (tail) mark(row, tail.split(' '));
  else {
    const syllables = row.content
      .match(/[a-z]+/gi)
      ?.flatMap((word) => {
        const w = word.toLowerCase(),
          last = dict.get(w);
        return last ? [w.slice(0, -last.length), last] : [w];
      })
      .filter(Boolean);
    if (syllables?.length >= 2) mark(row, syllables.slice(-2));
  }
}
function phrase(row, score) {
  row.sung = true;
  row.score = score;
  simple(row);
}
function seasonal(row, call) {
  const matches = [...row.content.matchAll(/alleluia/gi)];
  if (!matches.length) return;
  const before = matches[0].index < 3;
  row.score = before
    ? call
      ? 'easter-call'
      : 'easter-reply'
    : call
      ? 'call-easter'
      : 'reply-easter';
  const start = matches[0].index;
  row.marks ??= [];
  row.marks.push({ start, end: start + 2, accent: true });
  row.marks.sort((a, b) => a.start - b.start);
}
// Recite through line wraps. The asterisk closes the three-note
// mediation, the answering half has five independent notes.
const syllables = new Map(
  words
    .trim()
    .split(/\s+/)
    .map((w) => [w.replaceAll('-', ''), w.split('-')])
);
for (const w of 'al-le-lu-ia a-dam cov-ers be-hold-ing a-bound-ing fath-om gra-cious dawn-ing sa-cri-ficed do-min-ion al-so res-ur-rec-tion fall-en a-sleep a-live spir-it on-ly glo-ry ex-alt heav-ens ev-er right-eous right-eous-ness ma-jes-ty cher-u-bim tem-ple fa-thers pow-ers en-fold-ing a-bove glo-ri-fy wa-ters ev-il a-gain giv-ing wor-ship pres-ence ev-er-last-ing gen-er-a-tions thank-ful sing-ing a-lone oth-er por-tals en-shrouds dark-ness sal-va-tion bor-ders bright-ness al-ways o-pen off-spring ar-ray com-pas-sion de-serve sin-ners wick-ed-ness for-give re-pent good-ness prais-es a-ges a-men'.split(
  ' '
))
  syllables.set(w.replaceAll('-', ''), w.split('-'));
import {
  songs,
  pattern,
  selection,
  cycleTone,
  psalmModes,
  preferred,
} from './repertoire';
const songNames = new Map(
  songs.flatMap(([name, id]) => [
    [normalize(name), id],
    [id, id],
  ])
);
for (const w of `ac-claim ac-claims ac-cord-ance a-dor-a-ble ad-vo-cate an-a-ni-as a-pos-tles ap-peal ar-mor ar-my as-sured a-za-ri-as be-gan be-hold-est be-liev-ers be-tween bot-tom bring-ing cap-tains char-i-ots con-demn con-stant cor-ners cov-er-eth cre-a-tion day-spring de-clared draw-eth dwell-est end-less en-dur-eth en-shroud-eth e-ter-nal ev-er-liv-ing ev-ery-thing ev-ery-where fam-i-ly fath-om-less fel-low-ship fir-ma-ment first-fruits fore-fa-ther for-give-ness for-ty giv-er glad-some glo-ri-fied glo-ri-ous-ly got-ten guid-ed hand-maid-en hard-en heart-i-ly heav-en-ly hence-forth hold-est hol-pen hom-age im-ag-i-na-tion in-deed in-hab-i-tants je-sus king-ly leav-en let-test light-en light-nings like-wise liv-eth long-er low-li-ness mag-ni-fied mag-ni-fies mar-tyrs mi-sa-el moun-tain nei-ther num-bered o-pen-ly o-ver-came o-ver-come par-don pass-o-ver phar-aoh por-tals pre-pare prom-ised proph-et prov-o-ca-tion ra-di-ance reck-on re-gard-ed re-joic-ing re-mem-ber-ing re-mis-sion re-nown re-vealed rich-ly rid-er ris-en rul-er sa-ba-oth seat-ed ser-a-phim set-ting sharp-ness shin-ing show-er show-ers sin-cer-i-ty sit-test sit-teth sow-ing spir-its splen-dor suf-fer-ing sure-ly sur-pass-es sur-pass-eth sur-pass-ing tak-est temp-ta-tion tempt-ed there-fore thy-self to-day took-est tri-umphed trum-pets trust-ed un-bound-ed u-ni-verse un-leav-ened un-wor-thy up-lift-ed ves-per vir-gin vis-it-ed vouch-safe where-by will-eth work-er wor-ships your-selves bless-ed voic-es ho-ly sav-ior re-joic-es be-fore heav-en peo-ple on-ly al-so pow-er gen-tiles be-yond di-eth eat-ing go-eth a-bra-ham`.split(
  ' '
))
  syllables.set(w.replaceAll('-', ''), w.split('-'));
function units(rows) {
  return rows.flatMap((row) =>
    [...row.content.matchAll(/[a-zᴏʀᴅ]+(?:[’']s)?/gi)].flatMap((m) => {
      const word = normalize(m[0].replace(/[’']s$/i, ''));
      let start = m.index;
      const parts = syllables.get(word) || [word];
      return parts.map((s, i) => {
        const end =
          i === parts.length - 1 ? m.index + m[0].length : start + s.length;
        const u = {
          row,
          start,
          end,
          last: i === parts.length - 1,
          weak: i > 0,
        };
        start = end;
        return u;
      });
    })
  );
}
function cue(u, slur = false, accent = true, optional = false) {
  (u.row.marks ??= []).push({
    start: u.start,
    end: u.end,
    accent,
    slur,
    optional,
  });
}
// Only merge pitches on genuinely short half-verses. The score for that
// verse is generated from the merged groups, including the same slurs.
function fitHalf(groups, n) {
  let core = groups.filter((g) => !g.optional);
  if (n >= core.length) return groups;
  while (core.length > Math.max(2, n)) {
    const i = core.length - 2;
    const j = core.length > 3 ? i - 1 : i;
    core.splice(j, 2, {
      ...core[j],
      notes: [...core[j].notes, ...core[j + 1].notes],
    });
  }
  if (n === 1) return [{ ...core[1], notes: core.flatMap((g) => g.notes) }];
  return core;
}
function pointHalf(rows, groups, sung) {
  const parts = units(rows);
  if (!parts.length) return groups;
  const model = fitHalf(groups, parts.length);
  const use = model.filter((g) => !g.optional);
  // Optional passing notes accommodate an unaccented intervening syllable.
  let spare = parts.length - use.length;
  for (let i = model.length - 1; i > 0 && spare > 0; i--) {
    if (!model[i].optional) continue;
    const k = use.indexOf(model[i + 1]);
    const u = parts[parts.length - use.length + k - 1];
    if (u?.weak) {
      use.splice(k, 0, model[i]);
      spare--;
    }
  }

  let at = parts.length - use.length;
  for (const g of use) {
    const u = parts[at++];
    if (g.cue || g.notes.length > 1 || g.optional)
      cue(u, g.notes.length > 1, g.cue || g.optional, g.optional);
  }
  if (sung) sung.push(chantLine(rows, use));
  return model;
}
// Map offsets in a sung local line back to the displayed lines it came from.
function spansForRows(rows) {
  let at = 0;
  return rows.map((row) => {
    const base = row.charOffset || 0;
    const span = {
      id: row.id,
      localStart: at,
      localEnd: at + row.content.length,
      rowStart: base,
      rowEnd: base + row.content.length,
    };
    at += row.content.length + 1;
    return span;
  });
}
function spanInRow(row, text) {
  const at = row.content.indexOf(text);
  const start = at >= 0 ? at : 0;
  return [
    {
      id: row.id,
      localStart: 0,
      localEnd: text.length,
      rowStart: start,
      rowEnd: start + text.length,
    },
  ];
}
// Keep the same optional notes and slurs as the pointed half verse.
function chantLine(rows, groups, manual) {
  const text = rows.map((l) => l.content).join(' '),
    rowSpans = spansForRows(rows);
  const notes = groups.map((g) => g.notes.map((n) => n.midi));
  const recite = -notes[0][0];
  // Carry exact text offsets through line wraps, independent of pronunciation.
  if (manual) {
    const letters = [...text.matchAll(/[a-zᴏʀᴅ]/gi)];
    let pos = letters.length - manual.join('').replace(/[+*]/g, '').length;
    const tail = notes.slice(1).flat();
    const anchors = [];
    let entry = 1;
    const cadence = manual.flatMap((s, i) => {
      const group = tail.splice(0, s.startsWith('*') ? 2 : 1);
      return s
        .replace('*', '')
        .split('+')
        .map((piece) => {
          anchors.push({
            at: letters[pos].index,
            group,
            accent: i === 0,
            source: entry,
          });
          pos += piece.length;
          return group;
        })
        .map((group) => {
          entry++;
          return group;
        });
    });
    return { text, notes: [recite, ...cadence], anchors, rowSpans };
  }
  const stops = units(rows).slice(-groups.length);
  const anchors = stops.map((u, i) => ({
    at:
      rows
        .slice(0, rows.indexOf(u.row))
        .reduce((n, r) => n + r.content.length + 1, 0) + u.start,
    group: notes[i],
    accent: !!(groups[i].cue || groups[i].optional),
    source: i,
  }));
  return {
    text,
    notes: groups.length === 1 ? notes : [recite, ...notes.slice(1)],
    anchors,
    rowSpans,
  };
}
function responseLine(row, notes, id = row.score) {
  const rowSpans = row.rowSpans || spansForRows([row]);
  const marks = (row.marks || []).filter((m) => m.accent);
  const ticks = cues[id] || [];
  const pins = marks
    .slice(0, ticks.length)
    .map((m, i) => ({ at: m.start, note: ticks[i] }));
  // Retain unbolded syllables inside the cadence as well (sal-VA-tion).
  if (
    pins.length === 1 &&
    row.pointing?.length === notes.length - pins[0].note &&
    row.pointing[0] === pins[0].at
  ) {
    const anchors = row.pointing.map((at, i) => ({
      at,
      group: [Math.abs(notes[pins[0].note + i])],
      accent: i === 0,
      source: pins[0].note + i,
    }));
    return { text: row.content, notes, anchors, rowSpans };
  }
  return { text: row.content, notes, pins, rowSpans };
}
export function splitSong(id, rows) {
  const parts = [];
  let part = [];
  const traditional = rows.some((l) =>
    /\b(thou|thy|thine|thee|hath|ye|art|doth)\b/i.test(l.content)
  );
  const skip =
    {
      venite: traditional ? [] : [13],
      jubilate: traditional ? [1, 3, 6] : [1, 4, 6],
      phoshilaron: [0, 3, 7],
      tedeum: traditional ? [] : [10],
      benedictus: traditional ? [10, 11] : [4, 12, 20],
      magnaetmirabilia: traditional ? [] : [0, 5],
      quaeritedominum: traditional ? [] : [9],
      paschanostrum: traditional ? [2] : [],
      gloriainexcelsis: traditional ? [2, 4] : [2, 4, 6, 8, 14, 16],
    }[id] || [];
  // A wrapped half-verse continues until its last line or an explicit star.
  rows.forEach((l, i) => {
    part.push(l);
    if (!l.content.includes('*') && skip.includes(i) && rows[i + 1]) return;
    parts.push(part);
    part = [];
  });
  return parts;
}
function recitingLine(row) {
  if (row.marks?.length) return;
  const first = units([row])[0];
  if (first) row.marks = [{ start: first.start, end: first.end, recite: true }];
}
function setChant(rows, id, score, role) {
  let verses = [];
  for (let i = 0; i < rows.length; i++) {
    const l = rows[i],
      key = normalize(l.content || '');
    if (
      !['leader', 'congregation'].includes(l.line_type) ||
      !key ||
      l.content.includes('<')
    )
      continue;
    if (key.startsWith('guideuswaking')) {
      const split = l.content.indexOf(';');
      if (split >= 0) {
        const a = {
            content: l.content.slice(0, split),
            id: l.id,
            charOffset: 0,
          },
          b = {
            content: l.content.slice(split + 1),
            id: l.id,
            charOffset: split + 1,
          };
        const form = pattern(score);
        l.localLines = [];
        form.halves = [
          pointHalf([a], form.halves[0], l.localLines),
          pointHalf([b], form.halves[1], l.localLines),
        ];
        l.marks = [
          ...(a.marks || []),
          ...(b.marks || []).map((m) => ({
            ...m,
            start: m.start + split + 1,
            end: m.end + split + 1,
          })),
        ];
        l.sung = true;
        l.score = score;
        l.chantPassage = true;
        l.formula = form;
        continue;
      }
    }
    if (
      ['venite', 'jubilate', 'paschanostrum'].includes(id) &&
      (l.line_type === 'leader' || rows[i - 1]?.line_type === 'leader') &&
      !l.content.includes('*')
    ) {
      if (l.line_type !== 'leader' || role === 'leader')
        phrase(l, l.line_type === 'leader' ? 'rise' : 'fall');
      continue;
    }
    l.sung = true;
    verses.push(l);
  }
  const halves = splitSong(id, verses);
  const explicit = preferred[id] === score && endings[score];
  const manual =
    explicit &&
    halves.every((part, i) => {
      const tail = explicit[i]?.join('').replace(/[+*]/g, '');
      return tail && normalize(part.at(-1).content).endsWith(tail);
    });
  let last = '',
    track;
  for (let i = 0; i < halves.length; i += 2) {
    const strain = score;
    const first = halves[i][0],
      form = pattern(strain);
    const sung = [];
    for (let j = 0; j < 2 && halves[i + j]; j++) {
      const part = halves[i + j];
      if (manual) {
        mark(part.at(-1), explicit[i + j]);
        sung.push(chantLine(part, form.halves[j], explicit[i + j]));
      } else form.halves[j] = pointHalf(part, form.halves[j], sung);
      for (const line of part) recitingLine(line);
    }
    const shape = JSON.stringify(form.halves);
    if (last !== shape) {
      first.score = strain;
      first.chantPassage = true;
      track = first.localLines = [];
      first.formula = form;
      last = shape;
    }
    track.push(...sung);
  }
}
function gregorian(lines, mode) {
  const score = pattern(mode);
  let rows = [],
    show = true,
    last = '',
    track,
    pair = [];
  function finish() {
    if (!rows.length) return;
    pair.push(rows);
    rows = [];
    if (pair.length === 2) render();
  }
  function render() {
    if (!pair.length) return;
    const form = { ...score, halves: [...score.halves] };
    const sung = [];
    pair.forEach((half, j) => {
      form.halves[j] = pointHalf(half, score.halves[j], sung);
    });
    const shape = JSON.stringify(form.halves);
    if (show || shape !== last) {
      const first = pair[0][0];
      first.score = mode;
      first.chantPassage = true;
      track = first.localLines = [];
      first.formula = form;
      show = false;
      last = shape;
    }
    track.push(...sung);
    pair = [];
  }
  for (const l of lines) {
    if (
      !l.sung ||
      l.content.toLowerCase().startsWith('glory be') ||
      l.preface
    ) {
      finish();
      render();
      if (l.line_type === 'heading') show = true;
    }
    if (!l.sung) continue;
    delete l.marks;
    delete l.score;
    rows.push(l);
    if (l.content.includes('*')) finish();
  }
  finish();
  render();
}

import { tunes } from './player';
function complete(lines) {
  for (const [i, row] of lines.entries()) {
    if (!row.score || row.localLines?.length) continue;
    const melody = tunes[row.score];
    if (!melody) continue;
    let text = row.content;
    const bar = melody.indexOf(0);
    if (bar >= 0 && /easter/.test(row.score)) {
      const leading = row.score.startsWith('easter');
      const alleluia = leading
        ? /^(?:\s*alleluia[,.!; ]*)+/i
        : /(?:alleluia[,.!; ]*)+$/i;
      const hit = text.match(alleluia);
      if (hit) {
        const rest = text.replace(alleluia, '');
        const firstText = leading ? hit[0] : rest,
          secondText = leading ? rest : hit[0];
        row.localLines = [
          {
            text: firstText,
            notes: melody.slice(0, bar),
            rowSpans: spanInRow(row, firstText),
          },
          {
            text: secondText,
            notes: melody.slice(bar + 1),
            rowSpans: spanInRow(row, secondText),
          },
        ];
        continue;
      }
    }
    row.localLines = [responseLine(row, melody.filter(Boolean))];
    if (['unison', 'father'].includes(row.score)) {
      for (const next of lines.slice(i + 1)) {
        if (next.score || !next.sung) break;
        row.localLines.push({
          text: next.content,
          notes: melody,
          rowSpans: spansForRows([next]),
        });
      }
    }
  }
  return lines;
}
export function prepare(modules, role, options = {}) {
  return modules.map((mod) => {
    const lines = mod.lines
      .filter((l) => l.line_type !== 'speaker')
      .map((l) => ({ ...l }));
    const head = normalize(
      lines.find((l) => l.line_type === 'heading')?.content || ''
    );
    const id = songNames.get(head) || songNames.get(normalize(mod.name || ''));
    if (id) {
      setChant(lines, id, selection(id, options), role);
      return { ...mod, lines: complete(lines) };
    }
    const ps = mod.name === 'Psalms' || /^thepsalms?appointed/.test(head);
    let inSuffrages = false;
    let isVerse = false,
      started = false,
      kyrie = false;
    for (const [i, l] of lines.entries()) {
      const next = lines[i + 1],
        key = normalize(l.content || '');
      if (l.line_type === 'heading') inSuffrages = key.includes('suffrages');
      const voice = ['leader', 'congregation'].includes(l.line_type);
      if (/creed/i.test(mod.name) && voice) {
        l.sung = true;
        if (!started) {
          l.score = 'unison';
          l.chantPassage = true;
          entry(l);
          started = true;
        }
      }
      if (
        (l.line_type === 'reader' || l.line_type === 'leader') &&
        key === 'thewordofthelord' &&
        normalize(next?.content || '') === 'thanksbetogod'
      ) {
        if (role === 'leader') phrase(l, 'rise');
        phrase(next, 'fall');
      }
      // The short prayers at Midday and Compline, BCP 2019 pp. 37 and 63.
      if (
        key === 'olordhearourprayer' &&
        normalize(next?.content || '') === 'andletourcrycometoyou'
      ) {
        const invitation = lines[i + 2];

        l.sung = next.sung = true;
        if (role === 'leader') {
          l.score = 'hear-leader';
          mark(l, ['our', 'prayer']);
        }
        next.score = 'hear-book';
        mark(next, ['to', 'you']);
        if (normalize(invitation?.content || '') === 'letuspray') {
          invitation.sung = true;
          if (role === 'leader') {
            invitation.score = 'pray';
            mark(invitation, ['us', 'pray']);
          }
        }
      }
      if (ps) {
        if (l.line_type === 'heading' && /^Psalm\s+\d/i.test(l.content))
          started = false;
        if (l.preface) {
          if (!started) {
            l.score = 'simple';
            l.chantPassage = true;
          }
          started = true;
          isVerse = true;
        }
        if (isVerse && ['congregation', 'leader'].includes(l.line_type)) {
          l.sung = true;
          if (
            l.content.includes('*') ||
            next?.preface ||
            !next ||
            !['congregation', 'leader'].includes(next.line_type) ||
            normalize(next.content || '').startsWith('glorybe')
          )
            simple(l);
        }
      }
      if (
        l.line_type === 'leader_dialogue' &&
        next?.line_type === 'congregation_dialogue'
      ) {
        const match = pairs.find(([prefix]) =>
          key.replace(/^(alleluia)+/, '').startsWith(prefix)
        );
        if (!match && !l.sung) {
          if (
            inSuffrages ||
            normalize(next.content).startsWith('weentreatyou')
          ) {
            l.sung = next.sung = true;
            if (role === 'leader') suffrage(l);
            suffrage(next);
          } else {
            if (role === 'leader') phrase(l, 'rise');
            phrase(next, 'fall');
          }
        }
        if (match) {
          const [, name, a, b] = match;
          l.sung = next.sung = true;
          next.score = name + '-book';
          if (role === 'leader') {
            l.score = name + '-leader';
            const invite = lines[i + 2];
            if (
              name === 'sal' &&
              normalize(invite?.content || '') === 'letuspray'
            ) {
              invite.sung = true;
              invite.score = 'sal-pray';
              entry(invite);
            }
          }
          if (role === 'leader') {
            if (a) mark(l, a.split(' '));
            else entry(l);
          }
          if (b) mark(next, b.split(' '));
          else entry(next);
          if (name === 'dismiss') {
            if (role === 'leader') seasonal(l, true);
            seasonal(next, false);
          }
          if (name === 'pre2' && role === 'leader' && l.marks?.length) {
            const god = /\bGod\b/i.exec(l.content);
            if (god)
              l.marks.unshift({
                start: god.index,
                end: god.index + 3,
                accent: true,
              });
          }
          if (name === 'pre3' && next.marks?.length) {
            const amen = /\bAmen\b/i.exec(next.content);
            if (amen)
              next.marks.push({
                start: amen.index,
                end: amen.index + 1,
                accent: true,
              });
          }
        }
      }
      if (
        !kyrie &&
        key === 'lordhavemercyuponus' &&
        normalize(next?.content || '') === 'christhavemercyuponus' &&
        normalize(lines[i + 2]?.content || '') === 'lordhavemercyuponus' &&
        lines
          .slice(i, i + 3)
          .every((row) =>
            /^\s*(Lord|Christ),?\s+have\s+mercy\s+upon\s+us[.,;!]?\s*$/i.test(
              row.content
            )
          )
      ) {
        l.kyrieLines = lines
          .slice(i, i + 3)
          .map(({ content, id, line_type }) => ({ content, id, line_type }));
        if (
          role === 'book' &&
          l.line_type === 'leader' &&
          next.line_type === 'congregation' &&
          lines[i + 2].line_type === 'leader'
        ) {
          next.kyrieLines = [{ ...l.kyrieLines[1], strain: 1 }];
          delete l.kyrieLines;
        } else {
          next.inKyrie = lines[i + 2].inKyrie = true;
        }
        kyrie = true;
      }
      if (
        key.startsWith('ourfatherwhoartinheaven') ||
        key.startsWith('ourfatherinheaven')
      ) {
        l.score = 'father';
        l.chantPassage = true;
        entry(l);
        for (const row of lines.slice(i)) {
          if (!['leader', 'congregation'].includes(row.line_type)) break;
          row.sung = true;
          recitingLine(row);
          if (normalize(row.content).endsWith('amen')) break;
        }
      }
      if (
        /Dismissal|Conclusion|Collect|Prayers/i.test(mod.name) &&
        l.line_type === 'leader' &&
        normalize(next?.content || '') === 'amen' &&
        role === 'leader' &&
        !l.score &&
        !l.content.includes('<')
      )
        phrase(l, 'rise');
      if (
        key === 'amen' &&
        (voice || l.line_type === 'congregation_dialogue')
      ) {
        l.score = 'amen';
        l.sung = true;
        mark(l, ['a', 'men']);
      }
      if (key.startsWith('thegraceofourlordjesuschrist')) {
        l.score = 'grace';
        l.sung = true;
        mark(l, ['ev', 'er', 'more']);
        if (normalize(next?.content || '') === 'amen') {
          next.sung = true;
          next.score = 'amen';
          if (role === 'leader') l.score = 'grace-leader';
          else {
            delete l.score;
            delete l.marks;
          }
          mark(next, ['a', 'men']);
        }
      }
    }
    if (ps && !options.gregorian) {
      let track,
        half = [];
      const finish = (end = 62) => {
        if (track && half.length) {
          const content = half.map((r) => r.content).join(' ');
          const last = half.at(-1);
          const shift = content.length - last.content.length;
          const marks = (last.marks || []).map((m) => ({
            ...m,
            start: m.start + shift,
          }));
          track.push(
            responseLine(
              { content, marks, rowSpans: spansForRows(half) },
              end === 67 ? tunes.rise : tunes.fall,
              end === 67 ? 'rise' : 'fall'
            )
          );
        }
        half = [];
      };
      for (const row of lines) {
        if (row.preface || !row.sung || /^glory be/i.test(row.content))
          finish();
        if (row.score === 'simple') track = row.localLines = [];
        if (!row.sung || /^glory be/i.test(row.content)) track = null;
        if (!track) continue;
        half.push(row);
        if (row.content.includes('*')) finish(67);
      }
      finish();
    }
    if (ps && options.gregorian) {
      const number = Number(
        lines
          .find((l) => /^Psalm\s+\d/i.test(l.content))
          ?.content.match(/\d+/)?.[0] || 1
      );
      gregorian(
        lines,
        psalmModes.includes(options.mode) ? options.mode : cycleTone(number)
      );
    }
    for (const row of lines) {
      if (row.sung && (ps || /creed/i.test(mod.name))) recitingLine(row);
      if (row.score && !row.formula && !row.marks?.length) {
        if (['simple', 'phos', 'champneys'].includes(row.score)) entry(row);
        else simple(row);
      }
    }
    return { ...mod, lines: complete(lines) };
  });
}
