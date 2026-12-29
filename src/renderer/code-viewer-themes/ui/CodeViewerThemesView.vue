<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage, BaseStatusMessage, BaseSubsectionHeader } from '#renderer/shared/ui/index.ts';
import { useDarkScheme } from '#renderer/shared/widgets/index.ts';
import { AUTO_CODE_VIEWER_THEME_ID } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { useChosenTheme } from '../application/use-chosen-theme.ts';
import { useSampleChoice } from '../application/use-sample-choice.ts';
import { useThemeEditor } from '../application/use-theme-editor.ts';
import { useThemeFiles } from '../application/use-theme-files.ts';
import NewThemeDialog from './NewThemeDialog.vue';
import ThemeEditor from './ThemeEditor.vue';
import ThemeList from './ThemeList.vue';

// The themes of the code, in Settings → Appearance: the list, and the one that the settings hold, to see and to change.
const isDark = useDarkScheme();
const { themes, choice, shown, error: choiceError, choose } = useChosenTheme(() => isDark.value);
const { theme, unsavedIds, isChanging, error, failures, outcome, edit, save, discard, reset, remove, creation, showAdded } = useThemeEditor(
  {
    shown,
    choose,
  },
);
const { isOpen: isCreationOpen, isCreating, error: creationError, failures: creationFailures } = creation;
const files = useThemeFiles(theme, showAdded);
const { isBusy: isExchanging, error: fileError, failures: fileFailures, outcome: fileOutcome } = files;
const { sample, choose: chooseSample } = useSampleChoice();

function removeShown(): void {
  files.forget();
  remove();
}
</script>

<template>
  <div class="settings-section code-themes">
    <BaseSubsectionHeader class="themes-header" :title="text('settings.codeThemes.title')">
      <BaseButton :label="text('settings.codeThemes.newTheme')" size="small" @click="creation.open" />
      <BaseButton :label="text('settings.codeThemes.import')" size="small" :is-busy="isExchanging" @click="files.importTheme" />
      <BaseButton :label="text('settings.codeThemes.export')" size="small" :is-busy="isExchanging" @click="files.exportTheme" />
    </BaseSubsectionHeader>
    <p class="muted intro"><AppText :text="text('settings.codeThemes.intro')" /></p>
    <BaseStatusMessage :message="choiceError === null ? null : describeError(choiceError)" is-small />
    <BaseErrorMessage :error="fileError" :announcement="fileFailures" is-scrolled-to />
    <BaseStatusMessage class="file-outcome" :message="fileOutcome" is-small />
    <div class="code-themes-body">
      <ThemeList class="list" :model-value="choice" :themes="themes" :unsaved-ids="unsavedIds" @update:model-value="choose" />
      <ThemeEditor
        :theme="theme"
        :is-auto="choice === AUTO_CODE_VIEWER_THEME_ID"
        :is-built-in="shown.isBuiltIn"
        :is-modified="shown.isModified"
        :is-unsaved="unsavedIds.has(theme.id)"
        :is-changing="isChanging"
        :error="error"
        :failures="failures"
        :outcome="outcome"
        :sample="sample"
        @edit="edit"
        @save="save"
        @discard="discard"
        @reset="reset"
        @remove="removeShown"
        @choose-sample="chooseSample"
      />
    </div>
    <NewThemeDialog
      v-model:open="isCreationOpen"
      :source-name="theme.name"
      :is-creating="isCreating"
      :error="creationError"
      :failures="creationFailures"
      @create="creation.create"
    />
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

// In a zoomed window, the buttons go under the title.
.themes-header {
  flex-wrap: wrap;
}

// The path of a file can be one long word.
.file-outcome {
  overflow-wrap: anywhere;
}

.code-themes-body {
  display: grid;
  grid-template-columns: minmax(220px, 0.4fr) minmax(0, 1fr);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}

// The list is as tall as the theme on show, and scrolls beside it.
.list {
  height: 0;
  min-height: 100%;
  border-right: 1px solid var(--border);
}

// In a narrow window, the theme on show goes under the list.
@container (max-width: 560px) {
  .code-themes-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .list {
    height: 260px;
    min-height: 0;
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
}
</style>
