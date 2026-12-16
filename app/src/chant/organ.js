// A gentle, sustained church organ (soft 8-foot diapason/flute) built from
// local Web Audio oscillators. No samples or external service are needed.
const PARTIALS = [
  { ratio: 1, gain: 0.55 },
  { ratio: 2, gain: 0.22 },
  { ratio: 3, gain: 0.075 },
  { ratio: 4, gain: 0.055 },
  { ratio: 6, gain: 0.02 },
];
const PEAK = 0.22;
const ATTACK = 0.06;
const RELEASE = 0.16;
const EPSILON = 1e-6;

export function loadOrgan() {
  return Promise.resolve();
}

// Join consecutive sounding notes of the same pitch into one held note.
// A rest, breath or phrase break leaves a gap, so those notes stay separate.
export function mergeOrganNotes(notes, tolerance = EPSILON) {
  const merged = [];
  for (const note of notes) {
    if (!note || !(note.end > note.start)) continue;
    const last = merged.at(-1);
    if (
      last &&
      last.midi === note.midi &&
      Math.abs(note.start - last.end) <= tolerance
    ) {
      last.end = Math.max(last.end, note.end);
    } else {
      merged.push({ ...note });
    }
  }
  return merged;
}

// Schedule one sustained organ note from `at` for `duration` seconds.
export function strike(context, output, midi, at, duration) {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const noteEnd = at + Math.max(0.04, duration);
  const attackEnd = Math.min(at + ATTACK, noteEnd);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(PEAK, attackEnd);
  gain.gain.setValueAtTime(PEAK, Math.max(attackEnd, noteEnd));
  gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd + RELEASE);
  gain.connect(output);

  const oscillators = PARTIALS.map((partial) => {
    const osc = context.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency * partial.ratio, at);
    const level = context.createGain();
    level.gain.setValueAtTime(partial.gain, at);
    osc.connect(level);
    level.connect(gain);
    osc.start(at);
    osc.stop(noteEnd + RELEASE + 0.02);
    return osc;
  });
  const primary = oscillators[0];
  let stopped = false;
  return {
    get onended() {
      return primary.onended;
    },
    set onended(handler) {
      primary.onended = handler;
    },
    stop(when = context.currentTime) {
      if (stopped) return;
      stopped = true;
      // A note that has not begun yet is cancelled completely.
      if (when < at) {
        for (const osc of oscillators) {
          try {
            osc.stop(at);
          } catch {
            // Already stopped or ended.
          }
        }
        return;
      }
      try {
        gain.gain.cancelScheduledValues(when);
        gain.gain.setTargetAtTime(0.0001, when, 0.012);
      } catch {
        // Some older Web Audio implementations lack these methods.
      }
      for (const osc of oscillators) {
        try {
          osc.stop(when + 0.05);
        } catch {
          // Already stopped or ended.
        }
      }
    },
  };
}
