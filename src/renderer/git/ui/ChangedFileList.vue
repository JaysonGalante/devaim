<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseIconButton, useKeptFocus } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { FileLayout, FolderEntry } from '../domain/changed-file-tree.ts';
import type { FileChoice } from '../domain/changes-views.ts';
import ChangedFileGroup from './ChangedFileGroup.vue';
import type { ShownFileGroup } from './use-file-pane.ts';

const { groups, chosen, hasFolders, hasExpanded } = defineProps<{
  groups: readonly ShownFileGroup[];
  chosen: FileChoice | undefined;
  hasFolders: boolean;
  hasExpanded: boolean;
}>();
const emit = defineEmits<{
  choose: [file: FileChoice];
  toggle: [group: string, folder: FolderEntry];
  toggleAll: [];
}>();
const layout = defineModel<FileLayout>({ required: true });

const render = useText();
const list = useTemplateRef<HTMLElement>('list');
useKeptFocus(list);
</script>

<template>
  <div class="file-pane">
    <div class="file-controls">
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
  display: flex;
  flex-direction: column;
}

.file-controls {
  display: flex;
  flex: none;
  justify-content: flex-end;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--border);
}

.file-groups {
  flex: 1;
  overflow: auto;
}

.file-groups:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}
</style>
