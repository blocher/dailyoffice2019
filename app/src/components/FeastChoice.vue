<template>
  <fieldset
    v-if="choices.length > 1"
    class="feast-choice"
    :class="{ 'feast-choice--list': choices.length > 2 }"
  >
    <legend class="feast-choice__legend">Choose one</legend>
    <label
      v-for="choice in choices"
      :key="choice.value"
      class="ui-check feast-choice__option"
    >
      <input
        ref="radios"
        type="radio"
        name="feast-choice"
        :value="choice.value"
        :checked="choice.selected"
        @change="emit('choose', choice.value)"
      />
      <span>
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
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--space-2) var(--space-5);
  max-width: 40rem;
  margin: 0 auto var(--space-5);
  padding: 0;
  border: 0;
}

.feast-choice__legend {
  width: 100%;
  margin-bottom: var(--space-1);
  font-variant-caps: all-small-caps;
  letter-spacing: 0.06em;
  text-align: center;
  color: var(--ink-soft);
}

.feast-choice__option {
  max-width: 19rem;
  padding-block: var(--space-1);
}

.feast-choice__note {
  display: block;
  font-size: var(--text-sm);
  font-style: italic;
  color: var(--ink-soft);
}

/* One under the other, the buttons line up. */
.feast-choice--list {
  flex-direction: column;
  width: fit-content;
}

.feast-choice--list .feast-choice__option {
  max-width: none;
}

@media (max-width: 559px) {
  .feast-choice {
    flex-direction: column;
    width: fit-content;
  }
}
</style>
