<!--
  A psalm's or canticle's Latin title, opened by a painted initial: a letter
  from the Lewis Psalter (Paris, about 1220-1245) or another manuscript, with
  a small scene inside it, that links to its page. The letters belong to the
  Latin words, so they stand here and not at the English text. Without a
  picture (see helpers/paintedInitials.js), when it can't be loaded, or with
  the Initials setting off, the title stands alone.
-->
<template>
  <div v-if="initial" class="painted-title">
    <a
      class="painted-title__link"
      :href="place.link"
      :title="about"
      target="_blank"
      rel="noopener"
      ><img
        class="painted-title__initial"
        :style="{ '--size': size }"
        :src="address"
        :width="initial.width"
        :height="initial.height"
        :alt="about"
        @error="failed = true"
    /></a>
    <div class="painted-title__words">
      <component :is="tag" class="painted-title__latin" :class="titleClass">
        <span lang="la" class="visually-hidden">{{ title }}</span>
        <!-- Drawn by CSS, so that the title's text is here only once: the
             office's contents and the book view read it from the page. -->
        <span aria-hidden="true" :data-rest="title.slice(1)"></span>
      </component>
    </div>
  </div>
  <component :is="tag" v-else :class="titleClass">{{ title }}</component>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { displayState } from '@/helpers/displayPreferences';
import { paintedInitial } from '@/helpers/paintedInitials';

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

const initial = computed(() =>
  displayState.dropCaps && !failed.value
    ? paintedInitial(props.picture, props.title)
    : null
);
// The page that the letter comes from: of the Lewis Psalter, or of the
// manuscript that it names itself.
const place = computed(() => {
  const { folio, source, link } = initial.value;
  if (source) return { source, link };
  return { source: `Lewis Psalter, fol. ${folio}`, link: `${SCANS}#a${folio}` };
});
// The tooltip, and what screen readers call the link: the library's name for
// the letter (the scribe's J is an I), what it shows, and where it is.
const about = computed(() => {
  const { letter, scene } = initial.value;
  const name = `Historiated initial ${letter === 'J' ? 'I' : letter}`;
  return `${name}: ${scene}. ${place.value.source}`;
});
// How much taller than a square initial: a letter with a long stem or tail
// has its own size, and the letter I is a strip beside several lines.
const size = computed(() => {
  const { size: own, width, height } = initial.value;
  return own || (height > 2 * width ? 1.62 : 1);
});
const address = computed(
  () => `${import.meta.env.BASE_URL}painted/psalms/${props.picture}.webp`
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

.painted-title__link {
  flex: none;
  border-radius: var(--radius-sm);
}

.painted-title__link:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.painted-title__initial {
  display: block;
  width: auto;
  height: calc(var(--size) * clamp(6rem, 30vw, 9.25rem));
  border-radius: var(--radius-sm);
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
</style>
