<template>
  <PaintedTitle
    v-if="line.picture"
    :picture="line.picture"
    :title="line.content"
    tag="h2"
  />
  <h2 v-else>{{ line.content }}</h2>
</template>

<script>
// @ is an alias to /src
import PaintedTitle from '@/components/PaintedTitle.vue';

export default {
  name: 'Office Heading',
  components: { PaintedTitle },
  props: ['line'],
};
</script>
