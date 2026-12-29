<script setup lang="ts">
import { BasePill } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import { type ListedTheme, listPreviewColors } from '../domain/themes.ts';

// What shows after the name of a theme in the list: what the user did to it, and a few of its colors, on its background. Auto has none.
const { listed, isUnsaved } = defineProps<{ listed: ListedTheme | undefined; isUnsaved: boolean }>();
</script>

<template>
  <span v-if="listed" class="theme-marks">
    <BasePill v-if="isUnsaved" :label="text('settings.codeThemes.unsaved')" tone="accent" />
    <BasePill v-else-if="listed.isModified" :label="text('settings.codeThemes.modified')" tone="warning" />
    <span class="theme-colors" aria-hidden="true" :style="{ backgroundColor: listed.theme.palette.background }">
      <span
        v-for="(color, index) in listPreviewColors(listed.theme)"
        :key="index"
        class="theme-color"
        :style="{ backgroundColor: color }"
      ></span>
    </span>
  </span>
</template>

<style scoped lang="scss">
.theme-marks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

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
