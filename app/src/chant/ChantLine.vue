<template>
  <Kyrie v-if="line.kyrieLines" :lines="line.kyrieLines" />
  <SungLine v-else-if="line.sung" :line="line" />
  <OfficeLine v-else :line="line" />
</template>

<script setup>
import Kyrie from './Kyrie.vue';
import SungLine from './SungLine.vue';
import OfficeLine from '@/components/OfficeLine.vue';
defineProps({ line: { type: Object, required: true } });
</script>
