<template>
  <div :class="{ row: dialogue }" class="sung-line">
    <div v-if="dialogue" class="column left">
      <p class="rubric">
        <em
          ><small>{{
            line.line_type === 'leader_dialogue' ? 'Officiant' : 'People'
          }}</small></em
        >
      </p>
    </div>
    <div :class="{ 'column right': dialogue }">
      <span :data-line-id="line.id"></span>
      <p
        :class="[
          line.indented || '',
          { 'extra-space-before': line.extra_space_before },
        ]"
      >
        <sup v-if="!dialogue && line.preface">{{ line.preface }}&nbsp;</sup
        ><span
          v-for="(s, i) in segments"
          :key="i"
          :class="{
            cue: s.accent,
            slur: s.slur,
            same: s.same,
            passing: s.optional,
            reciting: s.recite,
            singing: s.singing,
          }"
          >{{ s.text }}</span
        >
      </p>
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue';
import { activeWord } from './player';
import { musicPrefs } from './settings';
const props = defineProps({ line: Object });
const dialogue = computed(() => props.line.line_type.endsWith('_dialogue'));
const pieces = computed(() => {
  const { content, marks = [] } = props.line;
  let pos = 0,
    items = [];
  for (const m of marks) {
    items.push({
      text: content.slice(pos, m.start),
      start: pos,
      end: m.start,
    });
    items.push({
      ...m,
      text: content.slice(m.start, m.end),
      start: m.start,
      end: m.end,
    });
    pos = m.end;
  }
  items.push({
    text: content.slice(pos).replace(/ \*$/, '\u00a0*'),
    start: pos,
    end: content.length,
  });
  return items;
});
const segments = computed(() => {
  const word = activeWord.value;
  if (
    !musicPrefs.singalong ||
    !word ||
    word.id !== props.line.id ||
    !props.line.content
  )
    return pieces.value;
  const out = [];
  for (const piece of pieces.value) {
    const { start, end, text } = piece;
    if (!text || end <= word.start || start >= word.end) {
      out.push(piece);
      continue;
    }
    const from = Math.max(start, word.start);
    const to = Math.min(end, word.end);
    if (from > start)
      out.push({
        ...piece,
        text: text.slice(0, from - start),
        start,
        end: from,
      });
    out.push({
      ...piece,
      text: text.slice(from - start, to - start),
      start: from,
      end: to,
      singing: true,
    });
    if (to < end)
      out.push({
        ...piece,
        text: text.slice(to - start),
        start: to,
        end,
      });
  }
  return out;
});
</script>
<style scoped>
.cue {
  font-weight: 600;
}
.slur {
  font-style: italic;
}
.reciting {
  text-decoration: overline;
}
.passing {
  text-decoration: underline dotted;
  text-underline-offset: 0.16em;
}
.same {
  text-decoration: underline;
  text-underline-offset: 0.14em;
}
.singing {
  font-weight: 700;
  background-color: var(--accent-wash);
  border-radius: var(--radius-sm);
}
</style>
