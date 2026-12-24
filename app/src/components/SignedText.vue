<template>
  <template v-for="(part, index) in parts" :key="`${index}-${part}`"
    ><span
      v-if="part === CROSS"
      class="sign-of-the-cross"
      :class="{ 'sign-of-the-cross--leading': index === 0 }"
      role="img"
      aria-label="sign of the cross"
      >{{ CROSS }}</span
    ><template v-else>{{ part }}</template></template
  >
</template>

<script setup>
/*
  A line of the office with ✠ where the sign of the cross is made (the
  "Sign of the cross" display option). The cross is set in red, as in the
  breviaries.
  A cross that opens the line is marked --leading, so that a drop cap (the
  "Drop caps" display option) falls on the first word, not on the cross.
  Each part's words are in its key, so that turning the option on or off draws
  it anew: the audio player splits the text into a span for each word, and Vue
  would change only the first piece.
*/
import { computed } from 'vue';

const props = defineProps({ text: { type: String, default: '' } });
const CROSS = '✠';
const parts = computed(() =>
  String(props.text || '')
    .split(/(✠)/)
    .filter(Boolean)
);
</script>
