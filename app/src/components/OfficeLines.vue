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
        :office="intercessionsOffice"
      />
    </div>
    <MyIntercessions
      v-if="
        intercessionsDate &&
        moduleIndex === intercessionsAt &&
        intercessionsLine === -1
      "
      :date="intercessionsDate"
      :office="intercessionsOffice"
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
  // The office, as a key from OFFICES in helpers/intercessions.js, so each
  // item shows only in the offices chosen for it.
  intercessionsOffice: { type: String, default: null },
});

// Where the reader's intercessions go: in Intercessions, Thanksgivings, and
// Praise (Morning and Evening Prayer), right after "The Officiant may invite
// the People to offer intercessions and thanksgivings"; at the end of the
// Intercessions of Family Prayer; and after the Great Litany when it is said
// in their place, but before the Prayer of St. John Chrysostom and the Grace
// that may end it. Midday Prayer and Compline have no such section; there the
// list goes after the collects, where the Prayer Book allows free
// intercessions, that is at the end of the section before the Nunc Dimittis
// (Compline) or the Dismissal (Midday Prayer).
const INTERCESSION_HEADINGS = [
  'Intercessions, Thanksgivings, and Praise',
  'Intercessions',
];
const LITANY_HEADINGS = ['The Great Litany', 'The Supplication'];
// Module names, which stay the same in every language.
const AFTER_COLLECTS_BEFORE = ['Nunc Dimittis', 'Conclusion'];
const INVITATION =
  /^The Officiant may invite the People to offer intercessions/;
// The rubrics that open the closing prayers of the Litany and Supplication.
const LITANY_ENDING =
  /^The Officiant may add other prayers, and may end the Litany|^The Supplication may end here/;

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
  const litany = headings.findLastIndex((h) => LITANY_HEADINGS.includes(h));
  if (litany !== -1) return litany;
  for (const name of AFTER_COLLECTS_BEFORE) {
    const next = props.modules.findIndex((module) => module?.name === name);
    if (next > 0) return next - 1;
  }
  return -1;
});

// The line it follows within that section (counted as drawn, without the
// audio's speaker lines), or -1 for the end of the section.
const intercessionsLine = computed(() => {
  const module = props.modules[intercessionsAt.value];
  if (!module) return -1;
  const lines = (module.lines || []).filter(
    (line) => line.line_type !== 'speaker'
  );
  const rubricAt = (pattern) =>
    lines.findIndex(
      (line) =>
        line.line_type === 'rubric' && pattern.test(String(line.content).trim())
    );
  const invitation = rubricAt(INVITATION);
  if (invitation !== -1) return invitation;
  const ending = rubricAt(LITANY_ENDING);
  return ending > 0 ? ending - 1 : -1;
});
</script>
