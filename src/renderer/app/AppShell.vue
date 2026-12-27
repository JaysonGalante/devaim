<script setup lang="ts">
import { nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { HelpView } from '#renderer/help/index.ts';
import { OverviewView, useAttentionCount, useLiveStatuses, useSeenProject } from '#renderer/overview/index.ts';
import { useProjectIds } from '#renderer/projects/index.ts';
import { ScheduledTasksView } from '#renderer/scheduling/index.ts';
import { NewProjectView, type NextScreen, ProjectWorkspaceView } from '#renderer/workspaces/index.ts';
import type { NotificationTarget } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import AppSidebar from './AppSidebar.vue';
import KeptScreen from './KeptScreen.vue';
import { useNavigation } from './navigation.ts';
import { isView } from './selection.ts';
import SettingsView from './SettingsView.vue';
import WelcomeScreen from './WelcomeScreen.vue';

// The window once devaim started: the sidebar, and one screen beside it, which the route tells. The dialog of a new
// project opens over them.
const navigation = useNavigation();
const projectIds = useProjectIds();
// Followed whatever the window shows, for the count of the sidebar.
const liveStatuses = useLiveStatuses();
const attentionCount = useAttentionCount(liveStatuses);
// While the dialog is open, the folder that its project goes in, null being outside every folder.
const newProject = shallowRef<{ readonly folderId: string | null } | null>(null);
const main = useTemplateRef<HTMLElement>('main');

useSeenProject(() => (isView(navigation.current.selection) ? null : navigation.current.selection));

// The user deleted the open project, with its button or with its folder: the Overview takes its place. Once they deleted the last
// one, the welcome takes the place of the list there. The control that had the focus can go with either: the Overview takes it then.
watch(projectIds, (ids) => {
  const { selection } = navigation.current;
  const isGone = !isView(selection) && !ids.includes(selection);
  const isEmptied = selection === 'overview' && ids.length === 0;
  if (isGone || isEmptied) void navigation.show('overview', { takesFocus: true });
});

// A project gives the focus to its terminal, and Settings to the name of its section. The other screens have no such place,
// so <main> takes it for them: Tab then goes on in the screen, not from the top of the sidebar.
watch(
  () => navigation.current,
  async ({ takesFocus }) => {
    await nextTick();
    if (takesFocus && document.activeElement === document.body) main.value?.focus();
  },
  { flush: 'post' },
);

function closeNewProject(next: NextScreen | null): void {
  newProject.value = null;
  if (next?.kind === 'project') void navigation.show(next.projectId);
  else if (next?.kind === 'settings') void navigation.show('settings', { section: next.sectionId, takesFocus: true });
}

function openNotification(target: NotificationTarget): void {
  giveFocusOnceDialogCloses();
  switch (target.kind) {
    case 'scheduled-tasks':
      void navigation.show('tasks');
      break;
    case 'settings':
      void navigation.show('settings', { section: target.sectionId });
      break;
    case 'project':
      // It may be deleted since: nothing opens then.
      if (projectIds.value.includes(target.projectId)) void navigation.show(target.projectId);
      break;
    default:
      throw new UnreachableCaseError(target);
  }
}

// The user can click a notification of the system while a dialog is open, such as the one that moves a project. What had
// the focus before the dialog can then be out of sight once it closes: the screen on show takes it.
function giveFocusOnceDialogCloses(): void {
  const closeDialog = (): void => {
    if (document.activeElement === document.body) void navigation.showAgain();
  };
  document.querySelector('dialog[open]')?.addEventListener('close', closeDialog, { once: true });
}
</script>

<template>
  <AppSidebar
    :selection="navigation.current.selection"
    :attention-count="attentionCount"
    @select="navigation.show($event)"
    @create-project="newProject = { folderId: $event }"
    @open-notification="openNotification"
  />
  <main ref="main" class="workspace-host" tabindex="-1">
    <KeptScreen selection="overview" :current="navigation.current">
      <OverviewView
        :live-statuses="liveStatuses"
        @open-project="(projectId, place) => navigation.show(projectId, { place })"
        @create-project="newProject = { folderId: null }"
      >
        <template #empty><WelcomeScreen @create-project="newProject = { folderId: null }" /></template>
      </OverviewView>
    </KeptScreen>
    <KeptScreen v-slot="{ lastShow }" selection="tasks" :current="navigation.current">
      <ScheduledTasksView :last-show="lastShow" />
    </KeptScreen>
    <KeptScreen v-slot="{ lastShow }" selection="settings" :current="navigation.current">
      <SettingsView :section="lastShow.section" :last-show="lastShow" @update:section="navigation.show('settings', { section: $event })" />
    </KeptScreen>
    <KeptScreen v-slot="{ lastShow }" selection="help" :current="navigation.current">
      <HelpView :section="lastShow.section" @update:section="navigation.show('help', { section: $event })" />
    </KeptScreen>
    <KeptScreen v-for="id in projectIds" :key="id" v-slot="{ isShown, lastShow }" :selection="id" :current="navigation.current">
      <ProjectWorkspaceView :project-id="id" :is-shown="isShown" :last-show="lastShow" />
    </KeptScreen>
  </main>
  <NewProjectView v-if="newProject" :folder-id="newProject.folderId" @closed="closeNewProject" />
</template>
