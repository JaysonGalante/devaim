<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseErrorMessage, BaseIconButton, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { ProjectTypeLabels } from '#shared/contract';
import type { FolderTree } from '#shared/folder-tree.ts';
import { text } from '#shared/i18n/text.ts';
import type { TreeItem } from '../../domain/project-tree.ts';
import ProjectTree from './ProjectTree.vue';
import type { ProjectSidebarHandle, ProjectTreeHandle } from './handles.ts';
import type { TreeAction, TreeState } from './tree-actions.ts';

// The sidebar: its buttons, why the last drop failed, and the projects in their folders. The headerActions slot goes before
// the buttons, and the footer slot under the list.
const { areAllCollapsed } = defineProps<{
  tree: FolderTree;
  projectTypes: ProjectTypeLabels;
  state: TreeState;
  areAllCollapsed: boolean;
  error: unknown;
  failures: number;
  listDestinationIds: (item: TreeItem) => ReadonlySet<string | null>;
}>();
const emit = defineEmits<{
  createProject: [];
  createFolder: [];
  toggleAll: [];
  action: [action: TreeAction];
  drop: [item: TreeItem, folderId: string | null];
}>();
defineSlots<{ headerActions?(): unknown; footer?(): unknown }>();

const list = useTemplateRef<ProjectTreeHandle>('list');
const newFolder = useTemplateRef<ButtonHandle>('newFolder');
const toggleAllLabel = computed(() => text(areAllCollapsed ? 'projects.sidebar.expandAll' : 'projects.sidebar.collapseAll'));

defineExpose({
  focusItem: (item) => {
    if (item) list.value?.focusItem(item);
    else newFolder.value?.focus();
  },
} satisfies ProjectSidebarHandle);
</script>

<template>
  <aside class="sidebar">
    <div class="sidebar-header">
      <span class="sidebar-title"><AppText :text="text('projects.sidebar.projects')" /></span>
      <div class="sidebar-actions">
        <slot name="headerActions" />
        <BaseIconButton
          :icon="areAllCollapsed ? 'expand-all' : 'collapse-all'"
          :label="toggleAllLabel"
          :hidden="tree.folders.length === 0"
          @click="emit('toggleAll')"
        />
        <BaseIconButton ref="newFolder" icon="folder-plus" :label="text('projects.sidebar.newFolder')" @click="emit('createFolder')" />
        <BaseIconButton icon="plus" :label="text('common.newProject')" @click="emit('createProject')" />
      </div>
    </div>
    <BaseErrorMessage :error="error" :announcement="failures" />
    <ProjectTree
      ref="list"
      :tree="tree"
      :project-types="projectTypes"
      :state="state"
      :list-destination-ids="listDestinationIds"
      @action="emit('action', $event)"
      @drop="(item, folderId) => emit('drop', item, folderId)"
    />
    <slot name="footer" />
  </aside>
</template>
