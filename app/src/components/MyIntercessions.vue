<template>
  <section
    v-if="intercessions.show"
    class="my-intercessions"
    aria-labelledby="my-intercessions-title"
  >
    <template v-if="due.length">
      <h3 id="my-intercessions-title" class="my-intercessions__title">
        My intercessions
      </h3>
      <ul class="my-intercessions__list">
        <li
          v-for="item in due"
          :key="item.id"
          :class="{ 'is-prayed': prayed(item.id) }"
        >
          <label class="my-intercessions__item">
            <input
              type="checkbox"
              :checked="prayed(item.id)"
              :aria-label="`Prayed for ${item.name}`"
              @change="togglePrayed(item.id, day)"
            />
            <span>
              <span class="my-intercessions__name">{{ item.name }}</span>
              <span v-if="item.note" class="my-intercessions__note">{{
                item.note
              }}</span>
            </span>
          </label>
        </li>
      </ul>
      <p class="my-intercessions__edit">
        <router-link to="/intercessions">Edit my list</router-link>
      </p>
    </template>
    <p v-else-if="!intercessions.items.length" class="my-intercessions__empty">
      <span id="my-intercessions-title" class="visually-hidden"
        >My intercessions</span
      >
      Keep a list of people and needs to pray for here.
      <router-link to="/intercessions">Start a list</router-link>
    </p>
  </section>
</template>

<script setup>
/*
  The reader's own intercessions, under the office's Intercessions,
  Thanksgivings, and Praise: those due on the office's day, each with a box to
  tick as it is prayed. See helpers/intercessions.js.
*/
import { computed } from 'vue';

import {
  dueOn,
  intercessions,
  isPrayed,
  togglePrayed,
} from '@/helpers/intercessions';

const props = defineProps({
  // The office's day: decides which weekday's names are shown.
  date: { type: Date, default: null },
});

const day = computed(() => props.date || new Date());
const due = computed(() => dueOn(intercessions.items, day.value));
// Ticks belong to the office's day, so tomorrow's office starts unticked.
const prayed = (id) => isPrayed(id, day.value);
</script>

<style scoped>
.my-intercessions {
  margin: 0.75em 0 1.25em;
  padding: 0.9em 1.1em;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm, 6px);
  background: color-mix(in srgb, var(--paper) 92%, var(--accent) 8%);
}

.my-intercessions__title,
/* The book's heading spacing is for the office's own headings. */
:is(#main, .book) .my-intercessions__title {
  margin: 0 0 0.4em;
  padding: 0;
  font-size: 1em;
  font-weight: normal;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.04em;
  color: var(--accent);
}

.my-intercessions__list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.my-intercessions__list li + li {
  margin-top: 0.35em;
}

.my-intercessions__item {
  display: flex;
  gap: 0.6em;
  align-items: flex-start;
  cursor: pointer;
}

.my-intercessions__item input {
  flex: none;
  width: 1.15em;
  height: 1.15em;
  margin-top: 0.2em;
  accent-color: var(--accent);
}

.my-intercessions__name {
  font-weight: 600;
}

.my-intercessions__note {
  display: block;
  font-size: 0.92em;
  color: var(--ink-soft);
}

.is-prayed .my-intercessions__name,
.is-prayed .my-intercessions__note {
  color: var(--ink-faint, var(--ink-soft));
}

.my-intercessions__edit,
.my-intercessions__empty {
  margin: 0.6em 0 0;
  font-size: 0.9em;
  font-style: italic;
  color: var(--ink-soft);
}

.my-intercessions__empty {
  margin: 0;
}

.my-intercessions__edit a,
.my-intercessions__empty a {
  color: var(--accent);
}
</style>
