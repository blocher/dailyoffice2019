<template>
  <div v-for="(module, moduleIndex) in modules" :key="module.name">
    <div
      v-for="(line, index) in module.lines.filter(
        (l) => l.line_type !== 'speaker'
      )"
      :key="`${index}-${line.content}`"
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
      />
      <OfficeLeaderDialogue
        v-if="line.line_type === 'leader_dialogue'"
        :line="line"
      />
      <OfficeCongregation
        v-if="line.line_type === 'congregation'"
        :line="line"
      />
      <OfficeCongregationDialogue
        v-if="line.line_type === 'congregation_dialogue'"
        :line="line"
      />
      <OfficeRubric v-if="line.line_type === 'rubric'" :line="line" />
      <OfficeSpacer v-if="line.line_type === 'spacer'" />
      <MyIntercessions
        v-if="
          intercessionsDate &&
          moduleIndex === intercessionsAt &&
          index === intercessionsLine
        "
        :date="intercessionsDate"
      />
    </div>
    <MyIntercessions
      v-if="
        intercessionsDate &&
        moduleIndex === intercessionsAt &&
        intercessionsLine === -1
      "
      :date="intercessionsDate"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import OfficeCitation from '@/components/OfficeCitation.vue';
import OfficeCongregation from '@/components/OfficeCongregation.vue';
import OfficeCongregationDialogue from '@/components/OfficeCongregationDialogue.vue';
import OfficeHTML from '@/components/OfficeHTML.vue';
import OfficeHeading from '@/components/OfficeHeading.vue';
import MyIntercessions from '@/components/MyIntercessions.vue';
import OfficeLeader from '@/components/OfficeLeader.vue';
import OfficeLeaderDialogue from '@/components/OfficeLeaderDialogue.vue';
import OfficeRubric from '@/components/OfficeRubric.vue';
import OfficeSpacer from '@/components/OfficeSpacer.vue';
import OfficeSubheading from '@/components/OfficeSubheading.vue';

/*
  The lines of an office, drawn with the book styles. Used by the office
  page and by the book reader.
*/
const props = defineProps({
  modules: { type: Array, default: () => [] },
  // The office's day. When given, the reader's own intercessions are shown
  // after the office's intercessions (see helpers/intercessions.js).
  intercessionsDate: { type: Date, default: null },
});

// Where the reader's intercessions go: in Intercessions, Thanksgivings, and
// Praise (Morning and Evening Prayer), right after "The Officiant may invite
// the People to offer intercessions and thanksgivings"; at the end of the
// Intercessions of Family Prayer; and after the Great Litany when it is said
// in their place.
const INTERCESSION_HEADINGS = [
  'Intercessions, Thanksgivings, and Praise',
  'Intercessions',
];
const LITANY_HEADINGS = ['The Great Litany', 'The Supplication'];
const INVITATION =
  /^The Officiant may invite the People to offer intercessions/;

function headingOf(module) {
  const heading = (module?.lines || []).find(
    (line) => line.line_type === 'heading'
  );
  return heading ? String(heading.content).trim() : '';
}

const intercessionsAt = computed(() => {
  const headings = props.modules.map(headingOf);
  const at = headings.findIndex((h) => INTERCESSION_HEADINGS.includes(h));
  if (at !== -1) return at;
  return headings.findLastIndex((h) => LITANY_HEADINGS.includes(h));
});

// The line it follows within that section (counted as drawn, without the
// audio's speaker lines), or -1 for the end of the section.
const intercessionsLine = computed(() => {
  const module = props.modules[intercessionsAt.value];
  if (!module) return -1;
  return (module.lines || [])
    .filter((line) => line.line_type !== 'speaker')
    .findIndex(
      (line) =>
        line.line_type === 'rubric' &&
        INVITATION.test(String(line.content).trim())
    );
});
</script>
