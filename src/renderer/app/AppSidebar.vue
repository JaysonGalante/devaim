<script setup lang="ts">
import { computed } from 'vue';
import { NotificationCenterView } from '#renderer/notifications/index.ts';
import { ProjectSidebarView } from '#renderer/projects/index.ts';
import { BaseIconButton, type IconName } from '#renderer/shared/ui/index.ts';
import type { NotificationTarget } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type Selection, type ViewName, isView } from './selection.ts';

// The sidebar of the window: the projects, with the bell of the notifications over them, and the buttons of the views
// under them. It asks the shell to show something else, or to open the dialog of a new project.
const { selection } = defineProps<{ selection: Selection }>();
const emit = defineEmits<{
  select: [selection: Selection];
  createProject: [folderId: string | null];
  openNotification: [target: NotificationTarget];
}>();

const VIEWS = [
  { name: 'tasks', icon: 'clock', label: text('common.scheduledTasks') },
  { name: 'settings', icon: 'gear', label: text('common.settings') },
  { name: 'help', icon: 'help', label: text('projects.sidebar.help') },
] as const satisfies ReadonlyArray<{ name: ViewName; icon: IconName; label: unknown }>;

const selectedProjectId = computed(() => (isView(selection) ? null : selection));
</script>

<template>
  <ProjectSidebarView
    :selected-project-id="selectedProjectId"
    @open-project="emit('select', $event)"
    @create-project="emit('createProject', $event)"
  >
    <template #headerActions><NotificationCenterView @open="emit('openNotification', $event)" /></template>
    <template #footer>
      <div class="sidebar-footer">
        <BaseIconButton
          v-for="{ name, icon, label } in VIEWS"
          :key="name"
          :icon="icon"
          :label="label"
          :is-current="name === selection"
          @click="emit('select', name)"
        />
      </div>
    </template>
  </ProjectSidebarView>
</template>
