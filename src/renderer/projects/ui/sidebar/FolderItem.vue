<script setup lang="ts">
import { computed } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseIcon, BaseMenu, type MenuItem } from '#renderer/shared/ui/index.ts';
import type { ProjectTypeLabels } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import type { FolderNode } from '#shared/folder-tree.ts';
import { text } from '#shared/i18n/text.ts';
import { type TreeItem, containsProject } from '../../domain/project-tree.ts';
import TreeLevel from './TreeLevel.vue';
import TreeRow from './TreeRow.vue';
import { type TreeAction, type TreeState, buildMenuFocusKey, buildRowFocusKey } from './tree-actions.ts';

// A folder of the sidebar, over what it holds unless it is folded.
const { node, state } = defineProps<{ node: FolderNode; depth: number; state: TreeState; projectTypes: ProjectTypeLabels }>();
const emit = defineEmits<{ action: [action: TreeAction] }>();

type MenuAction = 'create-project' | 'create-folder' | 'rename' | 'move' | 'delete';
const MENU: ReadonlyArray<MenuItem<MenuAction>> = [
  { id: 'create-project', label: text('projects.sidebar.newProjectHere') },
  { id: 'create-folder', label: text('projects.sidebar.newSubfolder') },
  { id: 'rename', label: text('projects.sidebar.rename') },
  { id: 'move', label: text('projects.sidebar.moveTo') },
  { id: 'delete', label: text('projects.sidebar.deleteFolder'), isDanger: true },
];

const render = useText();
const item = computed((): TreeItem => ({ kind: 'folder', id: node.folder.id }));
const groupId = computed(() => `folder-group-${node.folder.id}`);
const isCollapsed = computed(() => state.collapsedIds.has(node.folder.id));
const isDeleting = computed(() => state.deletingIds.has(node.folder.id));
const isBusy = computed(() => state.busyIds.has(node.folder.id));
const holdsSelection = computed(
  () => isCollapsed.value && state.selectedProjectId !== null && containsProject(node, state.selectedProjectId),
);

function toAction(menuAction: MenuAction): TreeAction {
  const { folder } = node;
  switch (menuAction) {
    case 'create-project':
      return { kind: 'create-project', folderId: folder.id };
    case 'create-folder':
      return { kind: 'create-folder', parentId: folder.id };
    case 'rename':
      return { kind: 'rename-folder', folder };
    case 'move':
      return { kind: 'choose-destination', item: item.value };
    case 'delete':
      return { kind: 'delete-folder', folder };
    default:
      throw new UnreachableCaseError(menuAction);
  }
}
</script>

<template>
  <li class="tree-item" :aria-busy="isDeleting ? 'true' : undefined">
    <TreeRow :item="item" :drop-folder-id="node.folder.id" :depth="depth" :is-busy="isBusy" :holds-selection="holdsSelection">
      <button
        class="folder-toggle"
        type="button"
        :aria-expanded="!isCollapsed"
        :aria-controls="groupId"
        :data-focus-key="buildRowFocusKey(item)"
        @click="emit('action', { kind: 'toggle-folder', folderId: node.folder.id })"
      >
        <BaseIcon name="chevron" />
        <BaseIcon name="folder" />
        <span class="folder-name">{{ node.folder.name }}</span>
        <span v-if="isDeleting" class="folder-status"><AppText :text="text('projects.sidebar.deleting')" /></span>
        <span v-else class="folder-count" :title="render(text('projects.sidebar.projectCount', { count: node.projectCount }))">
          {{ node.projectCount }}
        </span>
      </button>
      <BaseMenu
        :label="text('projects.sidebar.actionsLabel', { name: node.folder.name })"
        :items="MENU"
        :disabled="isBusy"
        :data-focus-key="buildMenuFocusKey(item)"
        @select="emit('action', toAction($event))"
      />
    </TreeRow>
    <TreeLevel
      :id="groupId"
      :level="node"
      :folder-id="node.folder.id"
      :depth="depth + 1"
      :state="state"
      :project-types="projectTypes"
      :hidden="isCollapsed"
      @action="emit('action', $event)"
    />
  </li>
</template>
