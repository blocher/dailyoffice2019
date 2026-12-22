<template>
  <fieldset v-if="choices.length > 1" class="feast-choice">
    <legend class="eyebrow feast-choice__legend">Choose one</legend>
    <label
      v-for="choice in choices"
      :key="choice.value"
      class="ui-check feast-choice__option"
      :class="{ 'is-selected': choice.selected }"
    >
      <input
        ref="radios"
        type="radio"
        name="feast-choice"
        :value="choice.value"
        :checked="choice.selected"
        @change="emit('choose', choice.value)"
      />
      <span class="feast-choice__name">
        {{ choice.name }}
        <span v-if="choice.note" class="feast-choice__note">{{
          choice.note
        }}</span>
      </span>
    </label>
  </fieldset>
</template>

<script setup>
import { ref, watch } from 'vue';

const props = defineProps({
  // [{ value, name, note, selected }]: the day's feast_choices from the API,
  // of value 'primary' and 'alternate', and on the Readings page the services.
  choices: { type: Array, default: () => [] },
});

const emit = defineEmits(['choose']);

// When the feast picked couldn't be loaded, the button goes back.
const radios = ref([]);
watch(
  () => props.choices,
  (choices) =>
    radios.value?.forEach((radio) => {
      radio.checked = choices.some(
        (c) => c.selected && c.value === radio.value
      );
    }),
  { flush: 'post' }
);
</script>

<style scoped>
.feast-choice {
  width: 100%;
  max-width: 34rem;
  min-width: 0;
  padding: 0;
  margin: 0 auto var(--space-5);
  border: 0;
}

.feast-choice__legend {
  width: 100%;
  margin-bottom: var(--space-1);
  text-align: center;
}

.feast-choice__option {
  display: flex;
  width: 100%;
  min-height: 2.75rem;
  padding: var(--space-2) var(--space-1);
  border-bottom: 1px solid var(--rule);
  color: var(--ink-soft);
  transition: color var(--duration) var(--ease);
}

.feast-choice__option:first-of-type {
  border-top: 1px solid var(--rule);
}

.feast-choice__option input {
  margin-top: 0.2rem;
}

.feast-choice__option:hover,
.feast-choice__option.is-selected {
  color: var(--ink);
}

.feast-choice__name {
  min-width: 0;
  line-height: 1.3;
  text-wrap: pretty;
}

.feast-choice__note {
  display: block;
  font-size: var(--text-sm);
  font-style: italic;
  color: var(--ink-soft);
}
</style>
