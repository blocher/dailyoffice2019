<template>
  <PaintedTitle
    v-if="line.picture"
    :picture="line.picture"
    :title="line.content"
    tag="h4"
    title-class="subheading"
  />
  <PsalmSection
    v-else-if="line.psalm_section"
    :letter="line.content"
    :section="line.section"
  />
  <h4 v-else class="subheading">
    {{ line.content }}
  </h4>
</template>

<script>
// @ is an alias to /src
import PaintedTitle from '@/components/PaintedTitle.vue';
import PsalmSection from '@/components/PsalmSection.vue';

export default {
  name: 'Office SubHeading',
  components: { PaintedTitle, PsalmSection },
  props: ['line'],
};
</script>
