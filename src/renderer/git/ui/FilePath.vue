<script setup lang="ts">
// The path of a file, on one line. A path too long shows its end, as its box is written from right to left. The bdi keeps the
// order of the path itself: else, a dot that starts it would end it.
const { path } = defineProps<{ path: string }>();
</script>

<template>
  <span class="file-path"
    ><bdi dir="ltr">{{ path }}</bdi></span
  >
</template>

<style scoped lang="scss">
.file-path {
  overflow: hidden;
  direction: rtl;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
