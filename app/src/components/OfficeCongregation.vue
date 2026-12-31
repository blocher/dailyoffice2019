<template>
  <span :data-line-id="line.id"></span>
  <p
    :class="[
      indentClass,
      { 'drop-cap': dropCap, 'drop-cap--woodcut': dropCap && woodcut },
    ]"
  >
    <sup v-if="line.preface" :class="{ 'drop-cap-number': dropCap }"
      >{{ line.preface }}&nbsp;</sup
    >
    <strong v-if="chant"
      ><ChantText :segments="chant" /><template v-if="asterisk"
        >&nbsp;*</template
      ></strong
    >
    <strong v-else>{{
      line.content.replace(' *', '*').replace('*', '&nbsp;*')
    }}</strong>
  </p>
</template>

<script>
// @ is an alias to /src
import ChantText from '@/components/ChantText.vue';
import { displayState } from '@/helpers/displayPreferences';

export default {
  name: 'Office Congregation',
  components: { ChantText },
  // dropCap: this line opens a psalm, canticle, prayer… (see OfficeLines.vue);
  // woodcut: it opens a psalm, with a woodcut initial.
  props: ['line', 'dropCap', 'woodcut'],
  computed: {
    // Psalm lines carry plainsong pointing when the verse has been pointed.
    chant() {
      return displayState.chantMode && this.line.chant ? this.line.chant : null;
    },
    asterisk() {
      return this.line.content.includes('*');
    },
    indentClass() {
      if (!this.line.indented) {
        return '';
      }
      return this.line.indented;
    },
  },
};
</script>
