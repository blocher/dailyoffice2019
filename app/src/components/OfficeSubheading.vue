<template>
  <PaintedTitle
    v-if="line.picture"
    :picture="line.picture"
    :title="line.content"
    tag="h4"
    title-class="subheading"
  />
  <h4
    v-else
    class="subheading"
    :class="{ 'psalm-section': line.psalm_section }"
  >
    {{ line.content }}
  </h4>
</template>

<script>
// @ is an alias to /src
import PaintedTitle from '@/components/PaintedTitle.vue';

export default {
  name: 'Office SubHeading',
  components: { PaintedTitle },
  props: ['line'],
};
</script>
