<template>
  <button
    type="button"
    class="office-tool chant-button"
    :class="{ 'is-on': role !== 'off' }"
    aria-haspopup="dialog"
    @click="open = true"
  >
    <UiIcon name="music" />
    Chant
  </button>
  <UiSheet v-model:open="open" side="auto" size="md" title="Chant">
    <div class="chant-settings">
      <p class="sheet-intro">
        Tap a staff to hear it. These choices apply to the offices and
        canticles.
      </p>
      <section class="sheet-block">
        <h3 class="sheet-block__title">Notation</h3>
        <p class="sheet-block__text">
          Show the pointed notation for People or Officiant, or turn chant off.
        </p>
        <UiSegmented
          :model-value="role"
          :options="roleOptions"
          block
          aria-label="Chant notation"
          @update:model-value="choose"
        />
      </section>
      <template v-if="role !== 'off'">
        <section class="sheet-block">
          <h3 class="sheet-block__title">Pitch</h3>
          <p class="sheet-block__text">
            Transpose playback while keeping the printed notation unchanged.
          </p>
          <label class="chant-field">
            <span>Playback pitch</span>
            <select
              class="ui-control"
              aria-label="Playback pitch in semitones"
              :value="transpose"
              @change="changePitch(Number($event.target.value))"
            >
              <option v-for="n in offsets" :key="n" :value="n">
                {{
                  n === 0
                    ? 'As written'
                    : (n > 0 ? '+' : '−') +
                      Math.abs(n) +
                      ' semitone' +
                      (Math.abs(n) === 1 ? '' : 's')
                }}
              </option>
            </select>
          </label>
        </section>
        <section class="sheet-block">
          <h3 class="sheet-block__title">Music</h3>
          <MusicOptions embedded />
        </section>
      </template>
    </div>
  </UiSheet>
</template>
<script setup>
import { defineAsyncComponent } from 'vue';
const MusicOptions = defineAsyncComponent(() => import('./MusicOptions.vue'));
import { ref } from 'vue';
import { transpose, changePitch } from './pitch';

import { role, choose } from './settings';
const open = ref(false);
const offsets = Array.from({ length: 25 }, (_, i) => i - 12);
const roleOptions = [
  { value: 'book', label: 'People' },
  { value: 'leader', label: 'Officiant' },
  { value: 'off', label: 'Off' },
];
</script>
<style scoped>
.chant-button {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.25rem;
  padding: 0.2rem 0.7rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-pill);
  background-color: var(--paper);
  color: var(--ink-soft);
  font-size: var(--text-sm);
  cursor: pointer;
  transition:
    border-color var(--duration) var(--ease),
    color var(--duration) var(--ease),
    background-color var(--duration) var(--ease);
}
.chant-button::before {
  content: '';
  position: absolute;
  inset: -0.25rem 0;
}
.chant-button:hover {
  border-color: var(--rule-strong);
  color: var(--ink);
}
.chant-button:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.chant-button .ui-icon {
  color: var(--accent);
}
.chant-button.is-on {
  border-color: var(--accent-rule);
  background-color: var(--accent-wash);
  color: var(--ink);
}
.chant-settings {
  display: flex;
  flex-direction: column;
}
.chant-settings .sheet-block:first-of-type {
  padding-top: 0;
  border-top: 0;
}
.chant-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-3);
  font-size: var(--text-sm);
}
.chant-field > span {
  font-family: var(--font-book);
  color: var(--ink-soft);
}
</style>
