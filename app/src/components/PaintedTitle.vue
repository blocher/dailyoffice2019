<!--
  A psalm's or canticle's Latin title, opened by a painted initial: a letter
  from the Lewis Psalter (Paris, about 1220-1245), with a small scene inside
  it, and by the title a link to its page of the manuscript. The letters
  belong to the Latin words, so they stand here and not at the English text.
  Without a picture (see helpers/paintedInitials.js), or when it can't be
  loaded, the title stands alone.
-->
<template>
  <div v-if="initial" class="painted-title">
    <img
      class="painted-title__initial"
      :class="{ 'painted-title__initial--tall': tall }"
      :src="source"
      :width="initial.width"
      :height="initial.height"
      :alt="initial.scene"
      @error="failed = true"
    />
    <div class="painted-title__words">
      <component :is="tag" class="painted-title__latin" :class="titleClass">
        <span lang="la" class="visually-hidden">{{ title }}</span>
        <!-- Drawn by CSS, so that the title's text is here only once: the
             office's contents and the book view read it from the page. -->
        <span aria-hidden="true" :data-rest="title.slice(1)"></span>
      </component>
      <p class="painted-title__source">
        <a :href="`${SCANS}#a${initial.folio}`" target="_blank" rel="noopener"
          >Lewis Psalter, fol. {{ initial.folio }}</a
        >
      </p>
    </div>
  </div>
  <component :is="tag" v-else :class="titleClass">{{ title }}</component>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import initials from '@/data/psalmInitials.json';

const SCANS = 'https://openn.library.upenn.edu/Data/0023/html/lewis_e_185.html';

const props = defineProps({
  // The picture's name in psalmInitials.json: "130", "te-deum"
  picture: { type: String, default: null },
  title: { type: String, required: true },
  // The title's own element and class
  tag: { type: String, default: 'p' },
  titleClass: { type: String, default: null },
});

const failed = ref(false);
watch(
  () => props.picture,
  () => {
    failed.value = false;
  }
);

const initial = computed(() => {
  const found = failed.value ? null : initials[props.picture];
  // The picture stands for the title's first letter, so it must be that one.
  return found && found.letter === props.title[0] ? found : null;
});
// The letter I is a strip beside several lines of the manuscript's text.
const tall = computed(() => initial.value.height > 2 * initial.value.width);
const source = computed(
  () => `${import.meta.env.BASE_URL}psalm-initials/${props.picture}.webp`
);
</script>

<style scoped>
.painted-title {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
  text-align: start;
}

.painted-title__initial {
  flex: none;
  width: auto;
  height: clamp(7rem, 36vw, 11rem);
  border-radius: var(--radius-sm);
}

.painted-title__initial--tall {
  height: clamp(13rem, 58vw, 18rem);
}

.painted-title__words {
  min-width: 0;
  max-width: 18rem;
}

.painted-title__latin {
  margin: 0;
  font-size: var(--text-lg);
}

[data-rest]::before {
  content: attr(data-rest);
}

.painted-title__source {
  margin: var(--space-1) 0 0;
  font-size: var(--text-sm);
  line-height: 1.35;
  color: var(--ink-soft);
}

.painted-title__source a {
  color: inherit;
}
</style>
