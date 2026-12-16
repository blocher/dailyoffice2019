<template>
  <ChantedLines v-if="role !== 'off'" :modules="modules" />
  <template v-else>
    <div v-for="module in modules" :key="module.name">
      <div
        v-for="(line, index) in module.lines.filter(
          (l) => l.line_type !== 'speaker'
        )"
        :key="`${index}-${line.content}`"
      >
        <OfficeLine :line="line" />
      </div>
    </div>
  </template>
</template>

<script setup>
import { defineAsyncComponent } from 'vue';
import { role } from '@/chant/settings';
const ChantedLines = defineAsyncComponent(
  () => import('@/chant/ChantedLines.vue')
);
import OfficeLine from './OfficeLine.vue';

/*
  The lines of an office, drawn with the book styles. Used by the office
  page and by the book reader.
*/
defineProps({
  modules: { type: Array, default: () => [] },
});
</script>
