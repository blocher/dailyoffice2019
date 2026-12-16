// Map each local line's original note entries to the notes drawn in a staff.
// A formula may be used for several verses; matching each line against the
// drawn halves keeps the active-note highlight tied to the printed note.

function layoutHalves(layout) {
  const halves = [];
  for (const [groupIndex, group] of (layout?.groups || []).entries()) {
    const halfIndex = group.half ?? (halves.length ? halves.length - 1 : 0);
    while (halves.length <= halfIndex) halves.push([]);
    for (const [noteIndex, note] of group.notes.entries()) {
      halves[halfIndex].push({
        group: groupIndex,
        note: noteIndex,
        midi: Math.abs(note.midi),
        optional: Boolean(group.optional),
      });
    }
  }
  return halves;
}

function matchNotes(target, refs, ti = 0, ri = 0, out = []) {
  if (ti === target.length) {
    for (; ri < refs.length; ri++) if (!refs[ri].optional) return null;
    return out.slice();
  }
  if (ri >= refs.length) return null;
  if (refs[ri].optional) {
    const skipped = matchNotes(target, refs, ti, ri + 1, out);
    if (skipped) return skipped;
  }
  if (refs[ri].midi === target[ti]) {
    out.push(refs[ri]);
    const matched = matchNotes(target, refs, ti + 1, ri + 1, out);
    if (matched) return matched;
    out.pop();
  }
  return null;
}

function entriesOf(line) {
  const entries = [];
  const aliases = new Map();
  const firstByArray = new Map();
  line.notes.forEach((value, index) => {
    if (value === 0) return;
    const isArray = Array.isArray(value);
    const values = isArray ? value.map((v) => Math.abs(v)) : [Math.abs(value)];
    if (!values.length) return;
    if (isArray && firstByArray.has(value)) {
      aliases.set(index, firstByArray.get(value));
      return;
    }
    if (isArray) firstByArray.set(value, index);
    entries.push({ index, values });
  });
  return { entries, aliases };
}

export function mapLocalLinesToLayout(localLines = [], layout) {
  const halves = layoutHalves(layout);
  const allRefs = halves.flat();
  let nextHalf = 0;
  return localLines.map((line) => {
    if (!line?.notes?.length) return null;
    const { entries, aliases } = entriesOf(line);
    const target = entries.flatMap((entry) => entry.values);
    if (!target.length) return null;
    let mapping = null;
    let isFull = false;
    if (halves.length > 1) {
      mapping = matchNotes(target, allRefs);
      isFull = Boolean(mapping);
    }
    if (!mapping) {
      const matches = halves
        .map((refs, index) => ({ index, mapping: matchNotes(target, refs) }))
        .filter((item) => item.mapping);
      if (matches.length) {
        const chosen =
          matches.find((item) => item.index === nextHalf) || matches[0];
        mapping = chosen.mapping;
        nextHalf = (chosen.index + 1) % halves.length;
      }
    }
    if (!mapping) return null;
    if (isFull) nextHalf = 0;
    const noteMap = [];
    let at = 0;
    for (const entry of entries) {
      noteMap[entry.index] = mapping.slice(at, at + entry.values.length);
      at += entry.values.length;
    }
    for (const [alias, source] of aliases) noteMap[alias] = noteMap[source];
    return noteMap;
  });
}

export function targetFor(source, noteMap) {
  if (!source || !noteMap) return null;
  const target = noteMap[source.entry]?.[source.note];
  return target ? { group: target.group, note: target.note } : null;
}
