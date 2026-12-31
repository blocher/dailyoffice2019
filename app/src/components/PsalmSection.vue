<!--
  The heading of a section of Psalm 119: its Latin title with a painted
  initial, when given (see psalmSection in helpers/paintedInitials.js), and
  its Hebrew letter.
-->
<template>
  <div class="psalm-section-head">
    <PaintedTitle
      v-if="section"
      :picture="section.picture"
      :title="section.title"
      tag="h4"
      title-class="subheading"
    />
    <h4 class="psalm-section">{{ letter }}</h4>
  </div>
</template>

<script setup>
import PaintedTitle from '@/components/PaintedTitle.vue';

defineProps({
  letter: { type: String, required: true },
  section: { type: Object, default: null },
});
</script>
