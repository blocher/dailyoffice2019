<!--
  A psalm's Latin title, opened by a painted initial: the letter that opens
  the same psalm in the Lewis Psalter (Paris, about 1220-1245), with a small
  scene inside it, and under the title a line saying what the scene is. The
  letters belong to the Latin words, so they stand here and not at the English
  text. A psalm without one (src/data/psalmInitials.json), or whose picture
  can't be loaded, has its title alone.
-->
<template>
  <div v-if="initial" class="psalm-title">
    <!-- The caption beside it says what the picture shows. -->
    <img
      class="psalm-title__initial"
      :class="{ 'psalm-title__initial--tall': tall }"
      :src="source"
      :width="initial.width"
      :height="initial.height"
      alt=""
      @error="failed = true"
    />
    <div class="psalm-title__words">
      <p class="page-lede psalm-title__latin" lang="la">
        <span class="visually-hidden">{{ title }}</span>
        <span aria-hidden="true">{{ title.slice(1) }}</span>
      </p>
      <p class="psalm-title__caption">
        {{ initial.scene }}.
        <a :href="SCANS" target="_blank" rel="noopener"
          >Lewis Psalter, Paris, 13th century</a
        >
      </p>
    </div>
  </div>
  <p v-else class="page-lede">{{ title }}</p>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import initials from '@/data/psalmInitials.json';

const SCANS = 'https://openn.library.upenn.edu/Data/0023/html/lewis_e_185.html';

const props = defineProps({
  number: { type: Number, required: true },
  title: { type: String, required: true },
});

const failed = ref(false);
watch(
  () => props.number,
  () => {
    failed.value = false;
  }
);

const initial = computed(() =>
  failed.value ? null : initials[props.number] || null
);
// The letter I is a strip beside several lines of the manuscript's text.
const tall = computed(() => initial.value.height > 2 * initial.value.width);
const source = computed(
  () => `${import.meta.env.BASE_URL}psalm-initials/${props.number}.webp`
);
</script>

<style scoped>
.psalm-title {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
  text-align: start;
}

.psalm-title__initial {
  flex: none;
  width: auto;
  height: 6.5rem;
  border-radius: var(--radius-sm);
}

.psalm-title__initial--tall {
  height: 12rem;
}

.psalm-title__words {
  min-width: 0;
  max-width: 18rem;
}

.psalm-title__latin {
  margin: 0;
  font-size: var(--text-lg);
}

.psalm-title__caption {
  margin: var(--space-1) 0 0;
  font-size: var(--text-sm);
  line-height: 1.35;
  color: var(--ink-soft);
}

.psalm-title__caption a {
  color: inherit;
}
</style>
