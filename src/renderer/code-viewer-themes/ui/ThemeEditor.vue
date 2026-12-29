<script setup lang="ts">
import { useId, useTemplateRef, watch } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDisclosure, BaseErrorMessage, BaseHint, BasePill, BaseStatusMessage } from '#renderer/shared/ui/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import type { PaletteKey } from '#shared/code-viewer-themes/palette.ts';
import { type TranslatableText, rawText, text } from '#shared/i18n/text.ts';
import { MAIN_COLORS, MORE_COLORS } from '../domain/colors.ts';
import type { CodeSample } from '../domain/samples.ts';
import ThemeColorFields from './ThemeColorFields.vue';
import ThemePreview from './ThemePreview.vue';

// The theme on show: what it looks like, its colors to change, and what the user can do with it.
const { theme, isAuto, isBuiltIn, isModified, isUnsaved, isChanging, error, failures, outcome, sample } = defineProps<{
  // With the changes that are not saved.
  theme: CodeViewerTheme;
  // Whether Auto shows it.
  isAuto: boolean;
  isBuiltIn: boolean;
  isModified: boolean;
  isUnsaved: boolean;
  // While it is saved, reset or deleted.
  isChanging: boolean;
  error: Error | null;
  failures: number;
  // What the last action did, for a screen reader: the marks beside the name show it.
  outcome: { readonly message: TranslatableText; readonly count: number } | null;
  sample: CodeSample;
}>();
const emit = defineEmits<{
  edit: [key: PaletteKey, color: string];
  save: [];
  discard: [];
  reset: [];
  remove: [];
  chooseSample: [id: string];
}>();

const id = useId();
const title = useTemplateRef<HTMLElement>('title');

const actions = useTemplateRef<HTMLElement>('actions');

// Delete theme goes with the theme. The title then takes its focus. The other buttons stay, faded while they have nothing to do: one
// that comes or goes would move the others under the pointer, between the two clicks of a double click.
watch(
  () => isBuiltIn,
  () => {
    if (actions.value?.contains(document.activeElement)) title.value?.focus({ preventScroll: true });
  },
);
</script>

<template>
  <div class="theme-editor">
    <div class="editor-header">
      <h4 ref="title" class="editor-title" tabindex="-1">
        <AppText :text="rawText(theme.name)" />
        <BasePill v-if="isAuto" :label="text('settings.codeThemes.autoName')" />
        <BasePill :label="text(isBuiltIn ? 'settings.codeThemes.builtInTheme' : 'settings.codeThemes.customTheme')" />
        <BasePill :label="text(theme.appearance === 'dark' ? 'settings.appearance.dark' : 'settings.appearance.light')" />
        <!-- One place for both, which stays while neither shows. -->
        <span class="editor-state">
          <BasePill :class="{ 'is-hidden': isUnsaved || !isModified }" :label="text('settings.codeThemes.modified')" tone="warning" />
          <BasePill :class="{ 'is-hidden': !isUnsaved }" :label="text('settings.codeThemes.unsaved')" tone="accent" />
        </span>
      </h4>
      <div ref="actions" class="editor-actions">
        <BaseButton
          :label="text('settings.codeThemes.discardChanges')"
          variant="quiet"
          size="small"
          :is-busy="isChanging || !isUnsaved"
          @click="emit('discard')"
        />
        <BaseButton
          v-if="isBuiltIn"
          :label="text('settings.codeThemes.reset')"
          size="small"
          :is-busy="isChanging || !isModified"
          @click="emit('reset')"
        />
        <BaseButton
          v-else
          :label="text('settings.codeThemes.delete')"
          variant="danger-quiet"
          size="small"
          :is-busy="isChanging"
          @click="emit('remove')"
        />
        <BaseButton
          :label="text('settings.codeThemes.saveChanges')"
          variant="primary"
          size="small"
          :is-busy="isChanging || !isUnsaved"
          @click="emit('save')"
        />
      </div>
    </div>
    <BaseErrorMessage :error="error" :announcement="failures" is-scrolled-to />
    <BaseStatusMessage :message="outcome?.message ?? null" :announcement="outcome?.count" is-visually-hidden />
    <ThemePreview :theme="theme" :sample="sample" @choose-sample="emit('chooseSample', $event)" />
    <div v-for="group in MAIN_COLORS" :key="group.title" class="color-group" role="group" :aria-labelledby="`${id}-${group.title}`">
      <h5 :id="`${id}-${group.title}`" class="color-title"><AppText :text="text(group.title)" /></h5>
      <ThemeColorFields :theme="theme" :keys="group.keys" @edit="(key, color) => emit('edit', key, color)" />
    </div>
    <BaseDisclosure>
      <template #summary><AppText :text="text('settings.codeThemes.moreColors', { count: MORE_COLORS.length })" /></template>
      <ThemeColorFields :theme="theme" :keys="MORE_COLORS" @edit="(key, color) => emit('edit', key, color)" />
    </BaseDisclosure>
    <BaseHint :message="text('settings.codeThemes.contrastHint')" />
  </div>
</template>

<style scoped lang="scss">
.theme-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-3);
}

.editor-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.editor-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--control-height-sm);
  margin: 0;
  font-size: var(--font-size-lg);
}

.editor-state {
  display: inline-grid;
  justify-items: start;
}

.editor-state > * {
  grid-area: 1 / 1;
}

.is-hidden {
  visibility: hidden;
}

.editor-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.color-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}

.color-title {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-regular);
}
</style>
