<template>
  <span :data-line-id="line.id"></span>
  <p v-if="!line.extra_space_before" :class="indentClass">
    <sup v-if="line.preface">{{ line.preface }}&nbsp;</sup>
    <template v-if="chant"
      ><ChantText :segments="chant" /><template v-if="asterisk"
        >&nbsp;*</template
      ></template
    >
    <SignedText v-else-if="signed" :text="spoken" />
    <template v-else>{{
      line.content.replace(' *', '*').replace('*', '&nbsp;*')
    }}</template>
  </p>
  <p
    v-if="line.extra_space_before"
    class="extra-space-before"
    :class="indentClass"
  >
    <sup v-if="line.preface">{{ line.preface }}</sup>
    <SignedText v-if="signed" :text="spoken" />
    <template v-else>{{
      line.content.replace(' *', '*').replace('*', '&nbsp;*')
    }}</template>
  </p>
</template>

<script>
// @ is an alias to /src
import ChantText from '@/components/ChantText.vue';
import SignedText from '@/components/SignedText.vue';
import { displayState } from '@/helpers/displayPreferences';
import { shownContent } from '@/helpers/signOfTheCross';

export default {
  name: 'Office Leader',
  components: { ChantText, SignedText },
  props: ['line'],
  computed: {
    // Psalm lines carry plainsong pointing when the verse has been pointed.
    chant() {
      return displayState.chantMode && this.line.chant ? this.line.chant : null;
    },
    // The words, with ✠ where the sign of the cross is made, when the reader
    // has "Sign of the cross" on (helpers/signOfTheCross.js).
    shown() {
      return shownContent(this.line);
    },
    signed() {
      return this.shown.includes('✠');
    },
    spoken() {
      return this.shown.replace(' *', '*').replace('*', '\u00a0*');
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

<style>
.extra-space-before {
  margin-top: 0.7em;
}
</style>
