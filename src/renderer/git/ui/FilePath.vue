<script setup lang="ts">
import { computed } from 'vue';

// The path of a file, on one line. A path too long shows its end, as its box is written from right to left. The bdi keeps the
// order of the path itself: else, a dot that starts it would end it.
const { path, emphasizeName } = defineProps<{ path: string; emphasizeName?: boolean }>();
const nameStart = computed(() => path.lastIndexOf('/') + 1);
</script>

<template>
  <span class="file-path">
    <bdi v-if="emphasizeName" dir="ltr"
      >{{ path.slice(0, nameStart) }}<strong>{{ path.slice(nameStart) }}</strong></bdi
    >
    <bdi v-else dir="ltr">{{ path }}</bdi>
  </span>
</template>

<style scoped lang="scss">
.file-path {
  overflow: hidden;
  direction: rtl;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

strong {
  color: var(--text);
}
</style>
