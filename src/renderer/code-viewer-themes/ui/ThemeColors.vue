<script setup lang="ts">
import { computed } from 'vue';
import { findTheme, listPreviewColors } from '../domain/themes.ts';

// A few colors of a theme, on its background, to tell it from the others in a list. Auto has none.
const { themeId } = defineProps<{ themeId: string }>();

const theme = computed(() => findTheme(themeId));
</script>

<template>
  <span v-if="theme" class="theme-colors" aria-hidden="true" :style="{ backgroundColor: theme.palette.background }">
    <span v-for="(color, index) in listPreviewColors(theme)" :key="index" class="theme-color" :style="{ backgroundColor: color }"></span>
  </span>
</template>

<style scoped lang="scss">
.theme-colors {
  display: flex;
  flex: none;
  gap: var(--space-1);
  padding: var(--space-1);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
}

.theme-color {
  width: var(--space-2);
  height: var(--space-2);
  border-radius: var(--radius-full);
}
</style>
