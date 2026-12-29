<script setup lang="ts">
import { computed } from 'vue';
import { BaseColorField } from '#renderer/shared/ui/index.ts';
import { listRaisedColors } from '#renderer/shared/widgets/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import { type PaletteKey, readPaletteColor } from '#shared/code-viewer-themes/palette.ts';
import { text } from '#shared/i18n/text.ts';
import { findColorLabel } from '../domain/colors.ts';

// Some colors of a theme, to change. Each one says in which color it shows, when it would be hard to read as it is.
const { theme, keys } = defineProps<{ theme: CodeViewerTheme; keys: readonly PaletteKey[] }>();
const emit = defineEmits<{ edit: [key: PaletteKey, color: string] }>();

const raised = computed(() => listRaisedColors(theme));

function describeRaised(key: PaletteKey) {
  const color = raised.value.get(key);
  return color === undefined ? undefined : text('settings.codeThemes.shownAs', { color });
}
</script>

<template>
  <div class="color-fields">
    <BaseColorField
      v-for="key in keys"
      :key="key"
      :label="text(findColorLabel(key))"
      :hint="describeRaised(key)"
      :model-value="readPaletteColor(theme.palette, key)"
      @update:model-value="emit('edit', key, $event)"
    />
  </div>
</template>

<style scoped lang="scss">
.color-fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(140px, 100%), 1fr));
  gap: var(--space-2);
}
</style>
