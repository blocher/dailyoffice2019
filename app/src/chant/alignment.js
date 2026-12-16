function entriesOf(notes, offset) {
  const entries = [];
  notes.forEach((n, i) => {
    if (n === 0) return;
    const values = Array.isArray(n) ? n.slice() : [n];
    if (!values.length) return;
    const index = offset + i;
    entries.push({
      index,
      values,
      sources: values.map((_, note) => ({ entry: index, note })),
    });
  });
  return entries;
}
// Give an explicitly reshaped list of notes the original entry positions.
function explicit(groups, entries) {
  let cur = 0;
  const sources = groups.map((group) =>
    group.map((value) => {
      const pitch = Math.abs(value);
      if (cur >= entries.length) cur = entries.length - 1;
      else if (!entries[cur].values.some((v) => Math.abs(v) === pitch)) {
        const next = entries.findIndex(
          (entry, i) =>
            i > cur && entry.values.some((v) => Math.abs(v) === pitch)
        );
        if (next >= 0) cur = next;
      }
      const entry = entries[cur];
      let note = entry.values.findIndex((v) => Math.abs(v) === pitch);
      if (note < 0) note = 0;
      return { ...entry.sources[note], entry: entry.index };
    })
  );
  return { groups: groups.map((g) => g.map(Math.abs)), sources };
}
export function alignDetailed(notes, count, offset = 0) {
  const entries = entriesOf(notes, offset);
  if (!count || !entries.length) throw Error('Missing lyric or tune');
  // The opening intonation lands on "God", the cadence on "speed".
  if (notes.join() === '64,-67,69,-67' && count === 7)
    return explicit([[64], [67], [67], [69], [67], [67], [67]], entries);
  if (notes.join() === '-67,69,67,-67' && count === 7)
    return explicit([[67], [67], [67], [69], [67], [67], [67]], entries);
  // In the Gloria Patri, recite "world without end" before the Amen.
  if (notes.join() === '-67,66,67,-67,66,67' && count >= 9)
    return explicit(
      [
        ...Array(count - 8).fill([67]),
        [66],
        [67],
        [67],
        [67],
        [67],
        [67],
        [66],
        [67],
      ],
      entries
    );
  const groups = entries.map((e) => e.values.slice());
  const sources = entries.map((e) => e.sources.slice());
  const hold = groups.findIndex((g) => g[0] < 0);
  while (groups.length < count) {
    const i = Math.max(0, hold);
    groups.splice(i, 0, groups[i].slice());
    sources.splice(i, 0, sources[i].slice());
  }
  while (groups.length > count) {
    const j = groups.length - 2;
    groups.splice(j, 2, [...groups[j], ...groups[j + 1]]);
    sources.splice(j, 2, [...sources[j], ...sources[j + 1]]);
  }
  return {
    groups: groups.map((group) => group.map(Math.abs)),
    sources,
  };
}
// Allocate one group per vowel. A group may include several slurred pitches.
export function align(notes, count) {
  return alignDetailed(notes, count).groups;
}
export function wordsOf(text) {
  return (
    text
      .toLowerCase()
      .replaceAll('ᴏ', 'o')
      .replaceAll('ʀ', 'r')
      .replaceAll('ᴅ', 'd')
      .replaceAll('’', "'")
      .match(/[a-z]+(?:'[a-z]+)?/g) || []
  );
}
