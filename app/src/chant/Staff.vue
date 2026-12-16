<template>
  <figure
    class="staff"
    :class="{
      father: score === 'father',
      reply: !split && score.endsWith('-book'),
      split,
    }"
  >
    <figcaption v-if="formula || titles[score]">
      {{ formula?.name || titles[score] }}
    </figcaption>
    <button
      class="audition"
      :style="{ '--score-width': width }"
      type="button"
      :aria-label="
        (playing === owner ? 'Stop' : 'Play') +
        (hasVoice ? ' ' + vocalLabel + ' · ' : ' organ · ') +
        (speaker ? speaker + ' · ' : '') +
        (formula?.name || labels[score] || titles[score] || 'response')
      "
      :aria-pressed="playing === owner"
      @click="play"
      :title="hasVoice ? vocalLabel : 'Organ · gentle local Web Audio diapason'"
    >
      <Formula
        v-if="drawing"
        :score="drawing"
        :layout="layout"
        :active="activeNoteState"
      />
      <span class="listen" aria-hidden="true">{{
        playing === owner ? '■' : '▶︎'
      }}</span>
    </button>
    <small v-if="hasVoice && playing === owner" class="instruction control">{{
      vocalLabel
    }}</small>
    <small v-if="score === 'father'" class="instruction"
      >Sing on one pitch throughout, including the Amen.</small
    >
    <small v-if="error" role="status"
      >Audio is unavailable in this browser.</small
    >
  </figure>
</template>
<script setup>
import { computed, ref, onBeforeUnmount, watch } from 'vue';
import {
  activeNote,
  instrument,
  tunes,
  playing,
  preview,
  stop,
} from './player';
import { staffWidth, staffLayout, responseScore } from './staffLayout';
import Formula from './Formula.vue';
import { pitches } from './repertoire';
import { mapLocalLinesToLayout } from './noteMap';
import { musicPrefs } from './settings';
const props = defineProps({
  formula: Object,

  localLines: Array,
  score: String,
  split: Boolean,
  speaker: String,
});
const hasVoice = computed(
  () => instrument.value === 'local' && props.localLines?.length
);
const vocalLabel = 'On-device voice';
const owner = Symbol(),
  error = ref(false);
const activeNoteState = computed(() =>
  musicPrefs.singalong && activeNote.value?.owner === owner
    ? activeNote.value
    : null
);
const noteMaps = computed(() =>
  props.localLines?.length && layout.value
    ? mapLocalLinesToLayout(props.localLines, layout.value)
    : []
);
async function play() {
  error.value = false;
  try {
    const lines = props.localLines?.map((line, i) =>
      noteMaps.value[i] ? { ...line, noteMap: noteMaps.value[i] } : line
    );
    await preview(
      props.score,
      owner,
      props.formula ? pitches(props.formula) : undefined,
      lines
    );
  } catch {
    error.value = true;
  }
}
function cancel() {
  if (playing.value === owner) stop();
}
onBeforeUnmount(cancel);
watch(() => props.localLines?.map((l) => l.text).join(), cancel);
watch(() => props.score, cancel);
watch(() => props.formula, cancel);

const labels = {
  simple: 'Psalm tone',
  merbecke: 'Suffrages · Merbecke, Matins, 1550',
  unison: 'Creed · recite on G',
  rise: 'Recite on G, finish on A',
  fall: 'Recite on G, finish on E',
  'hear-leader': 'O Lord, hear our prayer · recite on E, then D–E',
  'hear-book': 'And let our cry come to you · recite on E, then D–E',
  'sal-pray': 'Let us pray · recite on G',
  'grace-leader': 'The Grace · Officiant',
  father: 'Our Father · recite on E',
  pray: 'Let us pray · E–D–E',
};
const titles = {
  kyrie: 'Kyrie',
  father: 'The Lord’s Prayer',
  amen: 'Amen',
  grace: 'The Grace',
};
const drawing = computed(
  () =>
    props.formula ||
    responseScore(
      props.score,
      tunes[props.score],
      labels[props.score] || titles[props.score] || 'Response'
    )
);
const layout = computed(() => drawing.value && staffLayout(drawing.value));
const width = computed(() => staffWidth(layout.value?.width ?? 540));
</script>
<style scoped>
.staff {
  break-inside: avoid;
  break-after: avoid;
  margin: 1em auto 0.45em;
  max-width: 100%;
}
.reply {
  margin: 0.2em 0 0.25em 19%;
}
.staff.split {
  margin: 0.5em 0 0.15em 4.5em;
  max-width: calc(100% - 4.5em);
}
@container chantline (width < 13.5em) {
  .staff.split {
    margin-left: 0;
    max-width: 100%;
  }
}
.instruction {
  display: block;
  text-align: center;
  font-style: italic;
  font-size: 0.76em;
  color: var(--ink-soft);
}
figcaption {
  font-size: 0.75em;
  letter-spacing: 0.055em;
  font-style: italic;
  text-align: center;
  color: var(--ink-soft);
  margin-bottom: 0.22em;
}
.audition {
  display: block;
  position: relative;
  box-sizing: border-box;
  width: calc(var(--score-width) + 1.35em);
  max-width: 100%;
  margin-inline: auto;
  padding: 0 1.35em 0 0;
  cursor: pointer;
  background: transparent;
  border: none;
  color: var(--ink);
  font: inherit;
}
.split .audition,
.reply .audition {
  margin-inline: 0;
}
.listen {
  position: absolute;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  font: normal 0.55em system-ui;
  color: var(--ink-soft);
}
.audition:hover .listen,
.audition[aria-pressed='true'] .listen {
  color: var(--ink);
}
</style>
