<template>
  <div class="officeHTML" v-html="content" />
</template>

<script setup>
import { computed } from 'vue';
import { displayState } from '@/helpers/displayPreferences';
import { markDropCap } from '@/helpers/dropCap';

const props = defineProps({
  line: { type: Object, required: true },
});

// Readings arrive as HTML lines; open each with a drop cap when chosen.
const content = computed(() =>
  displayState.dropCaps ? markDropCap(props.line.content) : props.line.content
);
</script>
