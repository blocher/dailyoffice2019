<template>
  <div :data-section="module.name" v-for="module in grouped" :key="module.name">
    <template v-for="(group, gi) in module.groups" :key="gi">
      <div
        v-if="group.staff"
        class="chant-group"
        data-chant-group
        :class="{ 'chant-line': role === 'leader' }"
      >
        <div class="chant-group__staff" :class="{ 'is-sticky': group.sticky }">
          <Staff
            :score="group.staff.score"
            :local-lines="group.staff.localLines"
            :formula="group.staff.formula"
            :split="
              role === 'leader' && group.staff.line_type.endsWith('_dialogue')
            "
            :speaker="
              group.staff.line_type === 'leader_dialogue'
                ? 'Officiant'
                : group.staff.line_type === 'congregation_dialogue'
                  ? 'People'
                  : ''
            "
          />
        </div>
        <div
          v-for="(line, index) in group.lines"
          :key="`${index}-${line.content}`"
          :data-kind="line.line_type"
        >
          <ChantLine :line="line" />
        </div>
      </div>
      <div
        v-else
        :data-kind="group.line.line_type"
        :key="`line-${group.line.content}`"
        :class="{ 'chant-line': group.line.score && role === 'leader' }"
      >
        <ChantLine :line="group.line" />
      </div>
    </template>
  </div>
</template>

<script setup>
/*
  The lines of an office, drawn with the book styles. Used by the office
  page and by the book reader.
*/
import ChantLine from './ChantLine.vue';
import Staff from '@/chant/Staff.vue';
import { computed } from 'vue';
import { prepare } from '@/chant/music';
import { role, musicPrefs } from '@/chant/settings';

const props = defineProps({
  modules: { type: Array, default: () => [] },
});
// A passage staff introduces the chant for the lines that follow, through
// the next heading or staff. Grouping lets it stay pinned while a long
// psalm or canticle scrolls by; response staves keep to their own line.
const TEXT_KINDS = [
  'leader',
  'congregation',
  'leader_dialogue',
  'congregation_dialogue',
  'reader',
];
function groupLines(lines) {
  const groups = [];
  let current = null;
  for (const line of lines) {
    if (line.score) {
      const group = { staff: line, lines: [line] };
      groups.push(group);
      current = line.chantPassage ? group : null;
      continue;
    }
    if (
      !current ||
      line.line_type === 'heading' ||
      line.line_type === 'subheading'
    ) {
      current = null;
      groups.push({ line });
      continue;
    }
    current.lines.push(line);
  }
  for (const group of groups) {
    if (group.staff)
      group.sticky =
        Boolean(group.staff.chantPassage) &&
        group.lines.filter((line) => TEXT_KINDS.includes(line.line_type))
          .length > 4;
  }
  return groups;
}
const prepared = computed(() =>
  prepare(
    props.modules.map((module, m) => ({
      ...module,
      lines: module.lines.map((line, i) =>
        line.id ? line : { ...line, id: `chant-${m}-${i}` }
      ),
    })),
    role.value,
    musicPrefs
  )
);
const grouped = computed(() =>
  prepared.value.map((module) => ({
    ...module,
    groups: groupLines(
      module.lines.filter((l) => l.line_type !== 'speaker' && !l.inKyrie)
    ),
  }))
);
</script>
<style scoped>
.chant-line {
  container: chantline / inline-size;
  break-inside: avoid;
}
.chant-group__staff.is-sticky {
  position: sticky;
  top: var(--header-offset, 0px);
  z-index: 20;
  margin-inline: calc(-1 * var(--main-content-gutter));
  padding-inline: var(--main-content-gutter);
  background-color: var(--paper);
  transition: top 260ms var(--ease);
}
.chant-group__staff.is-sticky .staff {
  margin-top: 0;
  padding-top: 0.5em;
}
</style>
