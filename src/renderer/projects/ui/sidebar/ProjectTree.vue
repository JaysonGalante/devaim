<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import type { ProjectTypeLabels } from '#shared/contract';
import type { FolderTree } from '#shared/folder-tree.ts';
import { text } from '#shared/i18n/text.ts';
import type { TreeItem } from '../../domain/project-tree.ts';
import TreeLevel from './TreeLevel.vue';
import type { ProjectTreeHandle } from './handles.ts';
import { type TreeAction, type TreeState, buildRowFocusKey } from './tree-actions.ts';
import { provideTreeDrag } from './tree-drag.ts';

// The projects of the sidebar, in their folders. A drop on the list, out of every row, takes the item out of its folder.
const { tree, listDestinationIds } = defineProps<{
  tree: FolderTree;
  projectTypes: ProjectTypeLabels;
  state: TreeState;
  // The folders that the item can go in, null being outside every folder.
  listDestinationIds: (item: TreeItem) => ReadonlySet<string | null>;
}>();
const emit = defineEmits<{ action: [action: TreeAction]; drop: [item: TreeItem, folderId: string | null] }>();

const LIST = { key: 'list', folderId: null };
const render = useText();
const list = useTemplateRef<HTMLElement>('list');
const isEmpty = computed(() => tree.folders.length === 0 && tree.projects.length === 0);
const drag = provideTreeDrag({
  listDestinationIds: (item) => listDestinationIds(item),
  onDrop: (item, folderId) => {
    emit('drop', item, folderId);
  },
});

defineExpose({
  focusItem: (item) => {
    list.value?.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(buildRowFocusKey(item))}"]`)?.focus();
  },
} satisfies ProjectTreeHandle);
</script>

<template>
  <nav
    ref="list"
    :class="['project-list', { 'is-drop-target': drag.target.value === LIST.key }]"
    :aria-label="render(text('projects.sidebar.projects'))"
    @dragover="drag.over($event, LIST)"
    @dragleave="drag.leave($event, LIST)"
    @drop="drag.drop($event, LIST)"
  >
    <p v-if="isEmpty" class="sidebar-empty"><AppText :text="text('projects.sidebar.empty')" /></p>
    <TreeLevel
      v-else
      :level="tree"
      :folder-id="null"
      :depth="0"
      :state="state"
      :project-types="projectTypes"
      @action="emit('action', $event)"
    />
  </nav>
</template>
