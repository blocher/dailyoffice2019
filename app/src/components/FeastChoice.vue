<template>
  <fieldset v-if="choices.length > 1" class="feast-choice">
    <legend class="feast-choice__legend">Keep today</legend>
    <label
      v-for="choice in choices"
      :key="choice.value"
      class="ui-check feast-choice__option"
    >
      <input
        type="radio"
        name="feast-choice"
        :value="choice.value"
        :checked="choice.value === selected"
        @change="emit('choose', choice.value)"
      />
      <span>{{ choice.name }}</span>
    </label>
  </fieldset>
</template>

<script setup>
defineProps({
  // The API's feast_choices: [{ value: 'primary' | 'alternate', name }]
  choices: { type: Array, default: () => [] },
  selected: { type: String, default: 'primary' },
});

const emit = defineEmits(['choose']);
</script>

<style scoped>
.feast-choice {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--space-2) var(--space-5);
  max-width: 40rem;
  margin: var(--space-4) auto 0;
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
  padding-block: var(--space-1);
}
</style>
