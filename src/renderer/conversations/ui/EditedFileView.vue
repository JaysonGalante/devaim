<script setup lang="ts">
import { computed } from 'vue';
import { DiffLines, FilePath, LineCounts } from '#renderer/git/index.ts';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseLinkButton } from '#renderer/shared/ui/index.ts';
import type { CodeViewerTheme, FileEdit } from '#shared/contract';
import { joinTexts, rawText, text } from '#shared/i18n/text.ts';
import { type ChangedFilePlace, type ProjectFolders, describeEdit, placeEditedFile } from '../domain/edited-files.ts';
import EditedFileCard from './EditedFileCard.vue';

// What a tool changed in a file. The lines that changed show at once. A file that is all new, or gone, is a line that unfolds.
const { edit, project, codeTheme } = defineProps<{ edit: FileEdit; project: ProjectFolders; codeTheme: CodeViewerTheme }>();
const emit = defineEmits<{ openInChanges: [file: ChangedFilePlace] }>();

const place = computed(() => placeEditedFile(edit.path, project));
const label = computed(() => joinTexts([describeEdit(edit), rawText(place.value.shownPath)], ' '));
</script>

<template>
  <EditedFileCard :label="label" :has-diff="edit.diff !== ''" :is-folded="edit.kind !== 'changed'">
    <template #line>
      <span class="edit-kind"><AppText :text="describeEdit(edit)" /></span>
      <FilePath class="mono" :path="place.shownPath" :title="edit.path" />
      <LineCounts :lines="edit.lines" />
    </template>
    <template #link>
      <BaseLinkButton
        v-if="place.inChanges"
        :label="text('conversations.edit.openInChanges')"
        :aria-label="text('conversations.edit.openInChangesLabel', { file: place.shownPath })"
        @click="emit('openInChanges', place.inChanges)"
      />
    </template>
    <template #diff><DiffLines :path="place.shownPath" :diff="edit.diff" :code-theme="codeTheme" /></template>
  </EditedFileCard>
</template>

<style scoped lang="scss">
.edit-kind {
  flex: none;
}
</style>
