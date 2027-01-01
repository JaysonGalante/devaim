<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue';
import { HelpView } from '#renderer/help/index.ts';
import { OverviewView, useAttentionCount, useLiveStatuses, useSeenProject } from '#renderer/overview/index.ts';
import { useProjectIds } from '#renderer/projects/index.ts';
import { QuickPromptView, usePromptDrafts, useQuickPrompts } from '#renderer/quick-prompts/index.ts';
import { ScheduledTasksView } from '#renderer/scheduling/index.ts';
import { BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { HANDOFF_PLACE, NewProjectView, type NextScreen, ProjectWorkspaceView } from '#renderer/workspaces/index.ts';
import type { NotificationTarget, QuickPromptHandoff } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import AppSidebar from './AppSidebar.vue';
import KeptScreen from './KeptScreen.vue';
import { useNavigation } from './navigation.ts';
import { isProjectSelection, quickPromptSelection, readQuickPromptSelection } from './selection.ts';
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
const newProject = shallowRef<{ readonly folderId: string | null; quickPrompt?: { promptId: string; handoff: QuickPromptHandoff } } | null>(
  null,
);
const main = useTemplateRef<HTMLElement>('main');
const sidebar = useTemplateRef<{ focusPromptCreate: () => void }>('sidebar');
const promptList = useQuickPrompts();
const drafts = usePromptDrafts();
const { prompts } = promptList;
const promptError = shallowRef<unknown>(null);
const currentPromptId = computed(() => readQuickPromptSelection(navigation.current.selection));
const promptIds = computed(() => [
  ...new Set([...prompts.value.map(({ id }) => id), ...drafts.ids, ...(currentPromptId.value ? [currentPromptId.value] : [])]),
]);
let isOpeningPrompt = false;

useSeenProject(() => (isProjectSelection(navigation.current.selection) ? navigation.current.selection : null));

// The user deleted the open project, with its button or with its folder: the Overview takes its place. Once they deleted the last
// one, the welcome takes the place of the list there. The control that had the focus can go with either: the Overview takes it then.
watch(projectIds, (ids) => {
  const { selection } = navigation.current;
  const isGone = isProjectSelection(selection) && !ids.includes(selection);
  const isEmptied = selection === 'overview' && ids.length === 0;
  if (isGone || isEmptied) void navigation.show('overview', { takesFocus: true });
});

watch(prompts, (list) => {
  if (list.some(({ id }) => id === currentPromptId.value)) navigation.remember(navigation.current.selection);
});

async function openNewPrompt(): Promise<void> {
  if (isOpeningPrompt) return;
  isOpeningPrompt = true;
  promptError.value = null;
  try {
    const { selection } = navigation.current;
    const id = await promptList.create(isProjectSelection(selection) ? selection : null);
    await navigation.show(quickPromptSelection(id), { takesFocus: true, remembers: false });
  } catch (error) {
    promptError.value = error;
  } finally {
    isOpeningPrompt = false;
  }
}

function openPrompt(id: string): void {
  void navigation.show(quickPromptSelection(id), { takesFocus: true, remembers: !drafts.ids.includes(id) });
}

async function onPromptDeleted(): Promise<void> {
  await navigation.show('overview');
  await nextTick();
  sidebar.value?.focusPromptCreate();
}

function quickPromptShortcut(event: KeyboardEvent): void {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    !event.ctrlKey ||
    !event.shiftKey ||
    event.metaKey ||
    event.altKey ||
    event.key.toLowerCase() !== 'k'
  )
    return;
  if (document.querySelector('dialog[open]') || (event.target instanceof Element && event.target.closest('.xterm'))) return;
  event.preventDefault();
  if (!event.repeat) void openNewPrompt();
}

onMounted(() => {
  document.addEventListener('keydown', quickPromptShortcut);
});
onUnmounted(() => {
  document.removeEventListener('keydown', quickPromptShortcut);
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
  const isFromPrompt = !!newProject.value?.quickPrompt;
  newProject.value = null;
  if (next?.kind === 'project') {
    void navigation.show(next.projectId, isFromPrompt ? { place: HANDOFF_PLACE } : {});
  } else if (next?.kind === 'settings') void navigation.show('settings', { section: next.sectionId, takesFocus: true });
}

function startFreeProject(promptId: string, handoff: QuickPromptHandoff): void {
  newProject.value = { folderId: handoff.folderId, quickPrompt: { promptId, handoff } };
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
    ref="sidebar"
    :selection="navigation.current.selection"
    :attention-count="attentionCount"
    @select="navigation.show($event)"
    @create-project="newProject = { folderId: $event }"
    @create-prompt="openNewPrompt"
    @open-prompt="openPrompt"
    @open-prompt-history="navigation.show('settings', { section: 'history', takesFocus: true })"
    @open-notification="openNotification"
  >
    <template #promptError><BaseErrorMessage :error="promptError" /></template>
  </AppSidebar>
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
      <SettingsView
        :section="lastShow.section"
        :last-show="lastShow"
        @update:section="navigation.show('settings', { section: $event })"
        @open-prompt="openPrompt"
      />
    </KeptScreen>
    <KeptScreen v-slot="{ lastShow }" selection="help" :current="navigation.current">
      <HelpView :section="lastShow.section" @update:section="navigation.show('help', { section: $event })" />
    </KeptScreen>
    <KeptScreen v-for="id in projectIds" :key="id" v-slot="{ isShown, lastShow }" :selection="id" :current="navigation.current">
      <ProjectWorkspaceView :project-id="id" :is-shown="isShown" :last-show="lastShow" />
    </KeptScreen>
    <KeptScreen
      v-for="id in promptIds"
      :key="`prompt-${id}`"
      v-slot="{ isShown, lastShow }"
      :selection="quickPromptSelection(id)"
      :current="navigation.current"
    >
      <QuickPromptView
        :id="id"
        :is-shown="isShown"
        :focus-request="lastShow"
        @back="navigation.show($event)"
        @deleted="onPromptDeleted"
        @free="startFreeProject"
        @handed-off="navigation.show($event, { place: HANDOFF_PLACE })"
      />
    </KeptScreen>
  </main>
  <NewProjectView v-if="newProject" :folder-id="newProject.folderId" :quick-prompt="newProject.quickPrompt" @closed="closeNewProject" />
</template>
