<script setup lang="ts">
import { computed } from 'vue';
import { NotificationCenterView } from '#renderer/notifications/index.ts';
import { ProjectSidebarView } from '#renderer/projects/index.ts';
import { AppText } from '#renderer/shared/i18n/index.ts';
import type { NotificationTarget } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type Selection, type ViewName, isView } from './selection.ts';

// The sidebar of the window: the projects, with the bell of the notifications over them, and the links to the views under
// them. It asks the shell for what only the shell does: to show something else, and to close the projects deleted.
const { selection, revealed } = defineProps<{
  selection: Selection;
  // The folder to unfold: a new object each time. Null until then.
  revealed: { readonly folderId: string | null } | null;
}>();
const emit = defineEmits<{
  select: [selection: Selection];
  createProject: [folderId: string | null];
  projectsDeleted: [projectIds: readonly string[]];
  openNotification: [target: NotificationTarget];
}>();

const VIEWS = [
  { name: 'tasks', label: text('common.scheduledTasks') },
  { name: 'settings', label: text('common.settings') },
  { name: 'help', label: text('projects.sidebar.help') },
] as const satisfies ReadonlyArray<{ name: ViewName; label: unknown }>;

const selectedProjectId = computed(() => (isView(selection) ? null : selection));
</script>

<template>
  <ProjectSidebarView
    :selected-project-id="selectedProjectId"
    :revealed="revealed"
    @open-project="emit('select', $event)"
    @create-project="emit('createProject', $event)"
    @projects-deleted="emit('projectsDeleted', $event)"
  >
    <template #headerActions><NotificationCenterView @open="emit('openNotification', $event)" /></template>
    <template #footer>
      <div class="sidebar-footer">
        <button
          v-for="{ name, label } in VIEWS"
          :key="name"
          :class="['sidebar-nav-item', { 'is-selected': name === selection }]"
          type="button"
          :aria-current="name === selection ? 'page' : undefined"
          @click="emit('select', name)"
        >
          <AppText :text="label" />
        </button>
      </div>
    </template>
  </ProjectSidebarView>
</template>
