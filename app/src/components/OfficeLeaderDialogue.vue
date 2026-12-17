<template>
  <div class="row">
    <div class="column left">
      <p class="rubric">
        <em><small>Officiant</small></em>
      </p>
    </div>
    <div class="column right">
      <span :data-line-id="line.id"></span>
      <p><SignedText :text="shown" /></p>
    </div>
  </div>
</template>

<script>
// @ is an alias to /src
import SignedText from '@/components/SignedText.vue';
import { shownContent } from '@/helpers/signOfTheCross';

export default {
  name: 'Office Leader Dialogue',
  components: { SignedText },
  props: ['line'],
  computed: {
    // With ✠ where the sign of the cross is made, when the reader wants it.
    shown() {
      return shownContent(this.line);
    },
  },
};
</script>
