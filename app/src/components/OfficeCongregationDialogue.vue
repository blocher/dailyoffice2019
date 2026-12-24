<template>
  <span :data-line-id="line.id"></span>
  <div class="row">
    <div class="column left">
      <p class="rubric">
        <em><small>People</small></em>
      </p>
    </div>
    <div class="column right">
      <p :class="{ 'drop-cap': dropCap, 'drop-cap--dialogue': dropCap }">
        <strong>{{ line.content }}</strong>
      </p>
    </div>
  </div>
</template>

<script>
// @ is an alias to /src

export default {
  name: 'Office Leader Dialogue',
  components: {},
  // dropCap: this response opens a set of versicles (see OfficeLines.vue).
  props: ['line', 'dropCap'],
};
</script>
