<template>
  <div ref="root">
    <div v-for="module in shownModules" :key="module.name">
      <div
        v-for="(line, index) in module.lines"
        :key="`${index}-${line.content}`"
        :class="{ 'clear-drop-cap': module.clearDropCaps.has(index) }"
      >
        <OfficeHeading v-if="line.line_type === 'heading'" :line="line" />
        <OfficeSubheading v-if="line.line_type === 'subheading'" :line="line" />
        <OfficeCitation v-if="line.line_type === 'citation'" :line="line" />
        <OfficeHTML
          v-if="line.line_type === 'html' || line.line_type === 'audio'"
          :line="line"
        />
        <OfficeLeader
          v-if="line.line_type === 'leader' || line.line_type === 'reader'"
          :line="line"
          :drop-cap="module.dropCaps.has(index)"
        />
        <OfficeLeaderDialogue
          v-if="line.line_type === 'leader_dialogue'"
          :line="line"
          :drop-cap="module.dropCaps.has(index)"
        />
        <OfficeCongregation
          v-if="line.line_type === 'congregation'"
          :line="line"
          :drop-cap="module.dropCaps.has(index)"
        />
        <OfficeCongregationDialogue
          v-if="line.line_type === 'congregation_dialogue'"
          :line="line"
          :drop-cap="module.dropCaps.has(index)"
        />
        <OfficeRubric v-if="line.line_type === 'rubric'" :line="line" />
        <OfficeSpacer v-if="line.line_type === 'spacer'" />
      </div>
    </div>
  </div>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
} from 'vue';
import OfficeCitation from '@/components/OfficeCitation.vue';
import OfficeCongregation from '@/components/OfficeCongregation.vue';
import OfficeCongregationDialogue from '@/components/OfficeCongregationDialogue.vue';
import OfficeHTML from '@/components/OfficeHTML.vue';
import OfficeHeading from '@/components/OfficeHeading.vue';
import OfficeLeader from '@/components/OfficeLeader.vue';
import OfficeLeaderDialogue from '@/components/OfficeLeaderDialogue.vue';
import OfficeRubric from '@/components/OfficeRubric.vue';
import OfficeSpacer from '@/components/OfficeSpacer.vue';
import OfficeSubheading from '@/components/OfficeSubheading.vue';
import { displayState } from '@/helpers/displayPreferences';
import { keepRoomBesideInitials, officeDropCapLines } from '@/helpers/dropCap';

/*
  The lines of an office, drawn with the book styles. Used by the office
  page and by the book reader.
*/
const props = defineProps({
  modules: { type: Array, default: () => [] },
});

const NO_DROP_CAPS = new Set();

// Speaker lines are for the audio only. With drop caps on, each psalm,
// canticle, prayer and set of versicles opens with one (see
// helpers/dropCap.js).
const shownModules = computed(() =>
  props.modules.map((module) => {
    const lines = module.lines.filter((l) => l.line_type !== 'speaker');
    const dropCaps = displayState.dropCaps
      ? officeDropCapLines(lines)
      : NO_DROP_CAPS;
    return {
      name: module.name,
      lines,
      dropCaps,
      clearDropCaps: new Set(
        [...dropCaps]
          .filter((index) => lines[index]?.indented === 'hangingIndent')
          .map((index) => index + 1)
          .filter((index) => lines[index]?.indented === 'indent')
      ),
    };
  })
);

// Lines beside an initial make room for it (see helpers/dropCap.js).
const root = ref(null);
let initials = null;
onMounted(() => {
  initials = keepRoomBesideInitials(root.value);
});
onUpdated(() => nextTick(() => initials?.arrange()));
onBeforeUnmount(() => initials?.stop());
</script>
