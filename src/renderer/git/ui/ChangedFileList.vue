<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseField, BaseIconButton, BaseStatusMessage, BaseTextInput, useKeptFocus } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { FileLayout, FolderEntry } from '../domain/changed-file-tree.ts';
import type { FileChoice } from '../domain/changes-views.ts';
import ChangedFileGroup from './ChangedFileGroup.vue';
import type { ShownFileGroup } from './use-file-pane.ts';

const { groups, chosen, fileCount, hasFolders, hasExpanded } = defineProps<{
  groups: readonly ShownFileGroup[];
  chosen: FileChoice | undefined;
  fileCount: number;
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
useKeptFocus(list);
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
    <div ref="list" class="file-groups" role="group" tabindex="-1" :aria-label="render(text('projects.changes.filesLabel'))">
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
  border-bottom: 1px solid var(--border);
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
