<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseMenu, BasePill } from '#renderer/shared/ui/index.ts';
import type { Project, ProjectTypeLabels } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeIssueReference } from '../../domain/issue-reference.ts';
import type { TreeItem } from '../../domain/project-tree.ts';
import TreeRow from './TreeRow.vue';
import { type TreeAction, buildMenuFocusKey, buildRowFocusKey } from './tree-actions.ts';

// A project of the sidebar, with where its setup stands.
const { project, projectTypes, folderId } = defineProps<{
  project: Project;
  projectTypes: ProjectTypeLabels;
  // The folder that shows it, null outside every folder.
  folderId: string | null;
  depth: number;
  isBusy: boolean;
  isSelected: boolean;
}>();
const emit = defineEmits<{ action: [action: TreeAction] }>();

const MENU = [{ id: 'move', label: text('projects.sidebar.moveTo') }] as const;
const item = computed((): TreeItem => ({ kind: 'project', id: project.id }));
</script>

<template>
  <li class="tree-item">
    <TreeRow :item="item" :drop-folder-id="folderId" :depth="depth" :is-busy="isBusy" :is-selected="isSelected">
      <button
        class="project-item"
        type="button"
        :aria-current="isSelected ? 'page' : undefined"
        :disabled="isBusy"
        :data-focus-key="buildRowFocusKey(item)"
        @click="emit('action', { kind: 'open-project', projectId: project.id })"
      >
        <span :class="['type-marker', `type-${project.type}`]" aria-hidden="true" />
        <span class="project-item-text">
          <span class="project-item-title">{{ project.issue.title }}</span>
          <span class="project-item-meta">
            <AppText :text="text(projectTypes[project.type].label)" /> · <AppText :text="describeIssueReference(project.issue)" />
          </span>
        </span>
        <BasePill v-if="project.status === 'setting-up'" :label="text('projects.sidebar.setup')" />
        <BasePill v-if="project.status === 'setup-failed'" :label="text('projects.sidebar.failed')" tone="danger" />
      </button>
      <BaseMenu
        :label="text('projects.sidebar.actionsLabel', { name: project.issue.title })"
        :items="MENU"
        :disabled="isBusy"
        :data-focus-key="buildMenuFocusKey(item)"
        @select="emit('action', { kind: 'choose-destination', item })"
      />
    </TreeRow>
  </li>
</template>
