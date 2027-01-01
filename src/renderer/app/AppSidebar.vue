<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { NotificationCenterView } from '#renderer/notifications/index.ts';
import { ProjectSidebarView } from '#renderer/projects/index.ts';
import { QuickPromptSidebarView } from '#renderer/quick-prompts/index.ts';
import { BaseIconButton, type IconName } from '#renderer/shared/ui/index.ts';
import type { NotificationTarget } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { type Selection, type ViewName, isProjectSelection, readQuickPromptSelection } from './selection.ts';

// The sidebar of the window: the projects, with the bell of the notifications over them, and the buttons of the views
// under them. It asks the shell to show something else, or to open the dialog of a new project.
// attentionCount is how many projects need the user: the button of the Overview shows it.
const { selection, attentionCount } = defineProps<{ selection: Selection; attentionCount: number }>();
const emit = defineEmits<{
  select: [selection: Selection];
  createProject: [folderId: string | null];
  createPrompt: [];
  openPrompt: [id: string];
  openPromptHistory: [];
  openNotification: [target: NotificationTarget];
}>();
defineSlots<{ promptError(): unknown }>();

const OTHER_VIEWS = [
  { name: 'tasks', icon: 'clock', label: text('common.scheduledTasks') },
  { name: 'settings', icon: 'gear', label: text('common.settings') },
  { name: 'help', icon: 'help', label: text('projects.sidebar.help') },
] as const satisfies ReadonlyArray<{ name: ViewName; icon: IconName; label: unknown }>;

const views = computed(
  (): ReadonlyArray<{ name: ViewName; icon: IconName; label: Text; count?: number }> => [
    { name: 'overview', icon: 'home', label: nameOverview(attentionCount), count: attentionCount },
    ...OTHER_VIEWS,
  ],
);
const selectedProjectId = computed(() => (isProjectSelection(selection) ? selection : null));
const prompts = useTemplateRef<{ focusCreate: () => void }>('prompts');

// The count is for the eyes only, so the name says it too.
function nameOverview(count: number): Text {
  if (count === 0) return text('overview.screen.title');
  return count === 1 ? text('projects.sidebar.overviewAttentionOne') : text('projects.sidebar.overviewAttention', { count });
}
defineExpose({
  focusPromptCreate: () => {
    prompts.value?.focusCreate();
  },
});
</script>

<template>
  <ProjectSidebarView
    :selected-project-id="selectedProjectId"
    @open-project="emit('select', $event)"
    @create-project="emit('createProject', $event)"
  >
    <template #headerActions><NotificationCenterView @open="emit('openNotification', $event)" /></template>
    <template #footer>
      <QuickPromptSidebarView
        ref="prompts"
        :selected-id="readQuickPromptSelection(selection)"
        @create="emit('createPrompt')"
        @open="emit('openPrompt', $event)"
        @history="emit('openPromptHistory')"
      />
      <slot name="promptError" />
      <div class="sidebar-footer">
        <BaseIconButton
          v-for="{ name, icon, label, count } in views"
          :key="name"
          :icon="icon"
          :label="label"
          :is-current="name === selection"
          :count="count"
          @click="emit('select', name)"
        />
      </div>
    </template>
  </ProjectSidebarView>
</template>
