<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseField, BaseIconButton, BaseStatusMessage, BaseTextInput, useKeptFocus } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { FileLayout, FolderEntry } from '../domain/changed-file-tree.ts';
import type { FileChoice } from '../domain/changes-views.ts';
import ChangedFileGroup from './ChangedFileGroup.vue';
import type { ChangedFileListHandle } from './handles.ts';
import type { ShownFileGroup } from './use-file-pane.ts';

const { groups, chosen, fileCount, progress, viewedCheckFailed, hasFolders, hasExpanded } = defineProps<{
  groups: readonly ShownFileGroup[];
  chosen: FileChoice | undefined;
  fileCount: number;
  progress: { marked: number; total: number };
  viewedCheckFailed: boolean;
  hasFolders: boolean;
  hasExpanded: boolean;
}>();
const emit = defineEmits<{
  choose: [file: FileChoice];
  toggle: [group: string, folder: FolderEntry];
  toggleAll: [];
}>();
const layout = defineModel<FileLayout>({ required: true });
const query = defineModel<string>('query', { required: true });

const render = useText();
const list = useTemplateRef<HTMLElement>('list');
const progressText = computed(() => text('projects.changes.viewedCount', progress));
const revealOptions = { block: 'nearest', inline: 'nearest', container: 'nearest' } as const;
useKeptFocus(list);

defineExpose({
  revealChoice() {
    list.value?.querySelector('[aria-current="true"]')?.scrollIntoView(revealOptions);
  },
} satisfies ChangedFileListHandle);
</script>

<template>
  <div class="file-pane">
    <div class="file-controls">
      <BaseField class="file-filter" :label="text('projects.changes.filterFiles')" is-label-muted>
        <BaseTextInput
          v-model="query"
          type="search"
          is-narrow
          :placeholder="text(fileCount === 1 ? 'projects.changes.filterOneFile' : 'projects.changes.filterFileCount', { count: fileCount })"
        />
      </BaseField>
      <BaseIconButton
        v-if="layout === 'tree'"
        size="small"
        :label="text(hasExpanded ? 'projects.changes.collapseFolders' : 'projects.changes.expandFolders')"
        :icon="hasExpanded ? 'collapse-all' : 'expand-all'"
        :is-busy="!hasFolders"
        @click="emit('toggleAll')"
      />
      <BaseIconButton
        size="small"
        :icon="layout === 'tree' ? 'file' : 'folder'"
        :label="text(layout === 'tree' ? 'projects.changes.showFlatFiles' : 'projects.changes.showFileTree')"
        @click="layout = layout === 'tree' ? 'flat' : 'tree'"
      />
    </div>
    <BaseStatusMessage :message="fileCount > 0 ? progressText : null" is-visually-hidden />
    <div v-if="fileCount > 0" class="viewed-progress">
      <div class="progress-label">
        <AppText :text="text('projects.changes.reviewProgress')" />
        <AppText :text="progressText" />
      </div>
      <progress
        class="progress-meter"
        :value="progress.marked"
        :max="Math.max(1, progress.total)"
        :aria-label="render(text('projects.changes.reviewProgress'))"
        :aria-valuetext="render(progressText)"
      />
    </div>
    <div ref="list" class="file-groups" role="group" tabindex="-1" :aria-label="render(text('projects.changes.filesLabel'))">
      <BaseStatusMessage class="filter-result" is-small :message="viewedCheckFailed ? text('projects.changes.viewedCheckFailed') : null" />
      <BaseStatusMessage
        class="filter-result"
        is-small
        :message="query.trim() && groups.length === 0 ? text('projects.changes.noFilesMatch') : null"
      />
      <ChangedFileGroup
        v-for="group in groups"
        :key="group.group.id"
        :shown="group"
        :layout="layout"
        :chosen="chosen"
        @choose="emit('choose', $event)"
        @toggle="emit('toggle', group.key, $event)"
      />
    </div>
  </div>
</template>

<style scoped lang="scss">
.file-pane {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
}

.file-controls {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: flex-end;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
}

.viewed-progress {
  flex: none;
  border-bottom: 1px solid var(--border);
}

.progress-label {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-1);
  padding: 0 var(--space-3) var(--space-1);
  color: var(--text-muted);
  font-size: var(--font-size-xs);
}

.progress-meter {
  display: block;
  width: 100%;
  height: var(--space-0-5);
  accent-color: var(--success);
}

.progress-meter::-webkit-progress-bar {
  background: var(--bg-elevated);
}

.progress-meter::-webkit-progress-value {
  background: var(--success);
}

.file-filter {
  flex: 1 1 7rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.filter-result:not(:empty) {
  margin: var(--space-2) var(--space-3);
}

.file-groups {
  flex: 1;
  overflow: auto;
}

.file-groups:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}
</style>
