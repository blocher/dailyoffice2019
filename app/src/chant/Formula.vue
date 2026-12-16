<template>
  <svg
    :viewBox="'0 0 ' + layout.width + ' 110'"
    fill="currentColor"
    role="img"
    :aria-label="score.name"
  >
    <path
      v-for="i in 5"
      :key="i"
      :d="'M0 ' + (16 + i * 10) + 'H' + (layout.width - 1)"
      stroke="currentColor"
      stroke-width="1"
    />
    <path :d="clef" transform="translate(2 56) scale(.04 -.04)" />
    <g v-for="i in Math.abs(score.key)" :key="'key' + i">
      <path
        v-if="score.key > 0"
        :d="sharp"
        :transform="
          'translate(' +
          (36 + i * 9) +
          ' ' +
          [0, 26, 41, 21][i] +
          ') scale(.034 -.034)'
        "
      />
      <path
        v-else
        d="M0 -19V5Q14 -1 9 -6Q6 -9 0 -3V0Q7 -7 6 -2Q6 1 1 4V-19Z"
        :transform="
          'translate(' + (35 + i * 10) + ' ' + [0, 46, 31, 51, 36][i] + ')'
        "
      />
    </g>
    <path
      v-for="bar in [...layout.bars, layout.width - 9]"
      :key="'bar' + bar"
      :d="'M' + bar + ' 26v40'"
      stroke="currentColor"
      stroke-width="1.5"
    />
    <path
      :d="'M' + (layout.width - 3) + ' 26v40'"
      stroke="currentColor"
      stroke-width="4"
    />
    <g v-for="(g, i) in layout.groups" :key="i">
      <path
        v-if="g.cue || g.optional"
        :d="'M' + g.x + ' 89v11'"
        stroke="currentColor"
        stroke-width="2"
        :stroke-dasharray="g.optional ? '3 2' : undefined"
      />
      <template v-for="(note, j) in g.notes" :key="j">
        <path
          v-for="(ledger, k) in ledgers(note.step)"
          :key="'l' + k"
          :d="'M' + (note.x - 11) + ' ' + ledger + 'h22'"
          stroke="currentColor"
          stroke-width="1"
        />
        <circle
          v-if="active && active.group === i && active.note === j"
          class="formula-note__halo"
          :cx="note.x"
          :cy="note.y"
          :r="g.recite ? 20 : 13"
        />
        <g
          :transform="'translate(' + note.x + ' ' + note.y + ')'"
          class="formula-note"
          :class="{
            'is-sung': active && active.group === i && active.note === j,
          }"
        >
          <path
            v-if="g.sharp"
            :d="sharp"
            transform="translate(-20 0) scale(.027 -.027)"
          />
          <path
            v-if="g.natural"
            d="M-17 -14v19l7 -3v-8l-7 3 M-10 2v11"
            stroke="currentColor"
            stroke-width="1.5"
            fill="none"
          />
          <rect v-if="g.recite" x="-14" y="-5" width="28" height="10" />
          <path
            v-else
            :d="note.open ? openHead : filled"
            :transform="
              g.optional
                ? 'translate(-4 0) scale(.026 -.026)'
                : 'translate(-6 0) scale(.04 -.04)'
            "
          />
          <path
            v-if="g.optional"
            d="M-7 -7q-7 7 0 14M7 -7q7 7 0 14"
            stroke="currentColor"
            fill="none"
          />
        </g>
      </template>
      <path
        v-if="g.notes.length > 1"
        :d="g.arc"
        stroke="currentColor"
        fill="none"
        stroke-width="1.65"
      />
    </g>
  </svg>
</template>
<script setup>
import { clef, sharp, filled, openHead } from './musicSymbols';
defineProps({ score: Object, layout: Object, active: Object });
// Short ledger lines for notes below the staff (or above, if ever needed).
function ledgers(step) {
  const lines = [];
  if (step < 2) for (let s = 0; s >= step; s -= 2) lines.push(76 - s * 5);
  else if (step > 10)
    for (let s = 12; s <= step; s += 2) lines.push(76 - s * 5);
  return lines;
}
</script>
<style scoped>
svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
.formula-note__halo {
  fill: color-mix(in srgb, var(--accent) 24%, transparent);
  pointer-events: none;
}
.formula-note.is-sung {
  fill: var(--accent);
  color: var(--accent);
  filter: drop-shadow(
    0 0 1.5px color-mix(in srgb, var(--accent) 60%, transparent)
  );
}
</style>
