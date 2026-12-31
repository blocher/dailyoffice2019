<template>
  <div ref="root">
    <div v-for="module in shownModules" :key="module.name">
      <div
        v-for="(line, index) in module.lines"
        :key="`${index}-${line.content}`"
        :class="{
          'beside-initial': line.beside === 'text',
          'beside-initial-gloria': line.beside === 'gloria',
        }"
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
          :woodcut="module.woodcuts.has(index)"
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
          :woodcut="module.woodcuts.has(index)"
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
import {
  keepRoomBesideInitials,
  officeDropCapLines,
  officeWoodcutLines,
  withoutPaintedOpenings,
} from '@/helpers/dropCap';
import { markPaintedTitles } from '@/helpers/paintedInitials';

/*
  The lines of an office, drawn with the book styles. Used by the office
  page and by the book reader.
*/
const props = defineProps({
  modules: { type: Array, default: () => [] },
});

const NO_DROP_CAPS = new Set();

// Speaker lines are for the audio only. With initials on, each psalm,
// canticle, prayer and set of versicles opens with one (see
// helpers/dropCap.js): a woodcut initial for each psalm, reading, canticle,
// creed, confession and run of prayers, a Lombardic one for the rest. Psalms
// and canticles that have a painted initial open with that instead.
const shownModules = computed(() => {
  const shown = props.modules.map((module) => {
    const spoken = module.lines.filter((l) => l.line_type !== 'speaker');
    const lines = displayState.dropCaps ? markPaintedTitles(spoken) : spoken;
    return {
      name: module.name,
      lines,
      dropCaps: displayState.dropCaps
        ? withoutPaintedOpenings(
            officeDropCapLines(lines),
            lines,
            module.painted
          )
        : NO_DROP_CAPS,
    };
  });
  const woodcuts = officeWoodcutLines(
    shown.map(({ name, lines, dropCaps }) => ({
      name,
      lines,
      openings: dropCaps,
    }))
  );
  return shown.map((module, index) => ({
    ...module,
    woodcuts: displayState.dropCaps ? woodcuts[index] : NO_DROP_CAPS,
  }));
});

// Lines beside an initial make room for it (see helpers/dropCap.js).
const root = ref(null);
let initials = null;
onMounted(() => {
  initials = keepRoomBesideInitials(root.value);
});
onUpdated(() => nextTick(() => initials?.arrange()));
onBeforeUnmount(() => initials?.stop());
</script>
