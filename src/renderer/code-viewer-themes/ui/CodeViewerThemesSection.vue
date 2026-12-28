<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseHint, BasePill, BaseStatusMessage, BaseSubsectionHeader } from '#renderer/shared/ui/index.ts';
import { AUTO_CODE_VIEWER_THEME_ID, type CodeViewerTheme } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { rawText, text } from '#shared/i18n/text.ts';
import type { CodeSample } from '../domain/samples.ts';
import ThemeList from './ThemeList.vue';
import ThemePreview from './ThemePreview.vue';

// The themes of the code, under the theme of devaim: the list, and what the chosen one looks like.
const { theme, sample, error } = defineProps<{
  // Null for Auto.
  theme: CodeViewerTheme | null;
  sample: CodeSample;
  // Why the last choice was not saved.
  error: Error | null;
}>();
const emit = defineEmits<{ choose: [id: string]; chooseSample: [id: string] }>();
</script>

<template>
  <div class="settings-section code-themes">
    <BaseSubsectionHeader :title="text('settings.codeThemes.title')" />
    <p class="muted intro"><AppText :text="text('settings.codeThemes.intro')" /></p>
    <div class="code-themes-body">
      <ThemeList class="list" :model-value="theme?.id ?? AUTO_CODE_VIEWER_THEME_ID" @update:model-value="emit('choose', $event)" />
      <div class="chosen">
        <h4 class="chosen-name">
          <AppText :text="theme ? rawText(theme.name) : text('settings.codeThemes.autoName')" />
          <BasePill v-if="theme" :label="text(theme.appearance === 'dark' ? 'settings.appearance.dark' : 'settings.appearance.light')" />
        </h4>
        <ThemePreview :theme="theme" :sample="sample" @choose-sample="emit('chooseSample', $event)" />
        <BaseHint :message="text('settings.codeThemes.contrastHint')" />
      </div>
    </div>
    <BaseStatusMessage :message="error === null ? null : describeError(error)" is-small />
  </div>
</template>

<style scoped lang="scss">
.code-themes {
  padding-top: 0;
  container-type: inline-size;
}

.intro {
  margin: 0;
}

.code-themes-body {
  display: grid;
  grid-template-columns: minmax(220px, 0.4fr) minmax(0, 1fr);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}

// The list scrolls beside the preview, which stays in sight.
.list {
  height: 420px;
  border-right: 1px solid var(--border);
}

.chosen {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  min-width: 0;
  padding: var(--space-3);
}

.chosen-name {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--control-height-sm);
  margin: 0;
  font-size: var(--font-size-lg);
}

// In a narrow window, the preview goes under the list.
@container (max-width: 560px) {
  .code-themes-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .list {
    height: 260px;
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
}
</style>
