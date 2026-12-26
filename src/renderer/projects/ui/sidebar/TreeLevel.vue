<script setup lang="ts">
import type { ProjectTypeLabels } from '#shared/contract';
import type { FolderTree } from '#shared/folder-tree.ts';
import FolderItem from './FolderItem.vue';
import ProjectItem from './ProjectItem.vue';
import type { TreeAction, TreeState } from './tree-actions.ts';

// What a folder holds, or what is outside every folder: its folders by name, then its projects.
const { state, folderId } = defineProps<{
  level: FolderTree;
  folderId: string | null;
  depth: number;
  state: TreeState;
  projectTypes: ProjectTypeLabels;
}>();
const emit = defineEmits<{ action: [action: TreeAction] }>();
</script>

<template>
  <ul class="tree-group">
    <FolderItem
      v-for="node in level.folders"
      :key="node.folder.id"
      :node="node"
      :depth="depth"
      :state="state"
      :project-types="projectTypes"
      @action="emit('action', $event)"
    />
    <ProjectItem
      v-for="project in level.projects"
      :key="project.id"
      :project="project"
      :project-types="projectTypes"
      :folder-id="folderId"
      :depth="depth"
      :is-busy="folderId !== null && state.busyIds.has(folderId)"
      :is-selected="project.id === state.selectedProjectId"
      @action="emit('action', $event)"
    />
  </ul>
</template>
