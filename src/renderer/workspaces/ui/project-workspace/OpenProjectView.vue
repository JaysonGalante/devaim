<script setup lang="ts">
import { computed, onMounted, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { describeModelWarning, describeSelection, useModelList } from '#renderer/agents/index.ts';
import { type ChangedFilePlace, ConversationView, type MessageFormHandle } from '#renderer/conversations/index.ts';
import { describeIssueReference, useProjectTypes } from '#renderer/projects/index.ts';
import { BaseEmptyState, BaseSplitPanes, type TitleHandle } from '#renderer/shared/ui/index.ts';
import type { Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { useLastFailure } from '../../application/use-last-failure.ts';
import { useProjectActions } from '../../application/use-project-actions.ts';
import { useProjectSettings } from '../../application/use-project-settings.ts';
import { useProjectTerminals } from '../../application/use-project-terminals.ts';
import { useWorkspaceSplit } from '../../application/workspace-split.ts';
import { HANDOFF_PLACE, type ProjectShow, findAskedTab, listDocumentTabs } from '../../domain/workspace-tabs.ts';
import ModelPanelView from '../ModelPanelView.vue';
import type { WorkspaceTerminalsHandle } from './handles.ts';
import ProjectDocumentsView from './ProjectDocumentsView.vue';
import WorkspaceBanners from './WorkspaceBanners.vue';
import WorkspaceHeader from './WorkspaceHeader.vue';
import WorkspaceTerminals from './WorkspaceTerminals.vue';

// A project at the place where it lives: its header, its documents, its agent, and its terminals, whose programs stop when it goes.
const { project, isShown, lastShow, isMoving, notice } = defineProps<{
  project: Project;
  isShown: boolean;
  // The last time that the project was shown, a new object each time. The tab that it asks for takes the focus, or else the open
  // one beside the documents.
  lastShow: ProjectShow;
  // While the user moves the project, devaim starts nothing in the folder that it leaves.
  isMoving: boolean;
  notice: Text | null;
}>();
const emit = defineEmits<{ move: []; closeNotice: [] }>();

const titleId = useId();
const header = useTemplateRef<TitleHandle>('header');
const terminalTabs = useTemplateRef<WorkspaceTerminalsHandle>('terminalTabs');
const conversation = useTemplateRef<MessageFormHandle>('conversation');
const projectTypes = useProjectTypes();
const modelList = useModelList();
const split = useWorkspaceSplit();
const { error, failures, dismiss, attempt } = useLastFailure();
const canStart = computed(() => isShown && !isMoving);
const handoffRequest = computed(() => {
  const place = lastShow.place;
  return place?.tab === HANDOFF_PLACE.tab && place.item === HANDOFF_PLACE.item ? lastShow : undefined;
});
// The agent goes on while the user runs the setup again.
const hasBeenReady = shallowRef(project.status === 'ready');
watch(
  () => project.status,
  (status) => {
    hasBeenReady.value ||= status === 'ready';
  },
);
const { tabs, activeTab, sessions, isSetupFailed, showAgentStart, run, show } = useProjectTerminals(() => project, {
  findScreen: (tabId) => terminalTabs.value?.findScreen(tabId) ?? null,
  findMessage: () => conversation.value,
  canStart: () => canStart.value,
});
const { selection, isAutoMode } = useProjectSettings(() => project, attempt);
const { openIssue, openFolder, isDeleting, remove, isSkippingSetup, skipSetup } = useProjectActions(() => project, attempt);
const statuses = computed(() => ({
  shell: sessions.shell.status.value,
  setup: sessions.setup.status.value,
}));

onMounted(showTerminal);
watch(() => lastShow, showTerminal, { flush: 'post' });
// How the documents show: as the window asked last, or on what the user opens from the conversation.
const documentShow = shallowRef<ProjectShow>(lastShow);
watch(
  () => lastShow,
  (show) => {
    documentShow.value = show;
  },
);

function showTerminal(): void {
  const isDocumentAsked = findAskedTab(listDocumentTabs(project), lastShow) !== null;
  void show(findAskedTab(tabs, lastShow) ?? activeTab.value, { isFocusKept: isDocumentAsked });
}

// The banner goes with the button that had the focus.
async function startAnyway(): Promise<void> {
  if (await skipSetup()) await show('agent', { isFocusKept: false });
}

function openChanges(): void {
  documentShow.value = { place: { tab: 'changes', item: project.worktreePath } };
}

function openInChanges({ worktreePath, path }: ChangedFilePlace): void {
  documentShow.value = { place: { tab: 'changes', item: worktreePath, file: path } };
}

function closeNotice(): void {
  emit('closeNotice');
  header.value?.focusTitle();
}

function dismissError(): void {
  dismiss();
  header.value?.focusTitle();
}
</script>

<template>
  <section class="project-workspace" :aria-labelledby="titleId" :hidden="!isShown">
    <WorkspaceHeader
      v-if="projectTypes"
      ref="header"
      v-model:is-auto-mode="isAutoMode"
      :project="project"
      :title-id="titleId"
      :type-label="text(projectTypes[project.type].label)"
      :issue-reference="describeIssueReference(project.issue)"
      :agent-label="describeSelection(selection, modelList)"
      :agent-warning="describeModelWarning(selection.model, modelList)"
      :is-deleting="isDeleting"
      @open-issue="openIssue"
      @open-folder="openFolder"
      @move="emit('move')"
      @delete="remove"
    >
      <template #modelPicker><ModelPanelView v-model="selection" :model-list="modelList" /></template>
    </WorkspaceHeader>
    <WorkspaceBanners
      :is-setup-failed="isSetupFailed"
      :is-skipping-setup="isSkippingSetup"
      :has-agent="hasBeenReady"
      :notice="notice"
      :error="error"
      :failures="failures"
      @retry-setup="run('setup')"
      @skip-setup="startAnyway"
      @close-notice="closeNotice"
      @dismiss-error="dismissError"
    />
    <BaseSplitPanes v-model="split.ratio" @resized="split.keep">
      <template #start>
        <ProjectDocumentsView :project="project" :is-shown="isShown" :last-show="documentShow" />
      </template>
      <template #end>
        <WorkspaceTerminals
          ref="terminalTabs"
          v-model="activeTab"
          :tabs="tabs"
          :statuses="statuses"
          @show="show"
          @input="(tabId, data) => sessions[tabId].input(data)"
          @resize="(tabId, size) => sessions[tabId].resize(size)"
          @restart="run"
        >
          <template #agent>
            <BaseEmptyState v-if="!hasBeenReady" :message="text('projects.workspace.waitingForSetup')" />
            <ConversationView
              v-else
              ref="conversation"
              :project="project"
              :is-shown="isShown && activeTab === 'agent'"
              :can-start="canStart"
              :handoff-request="handoffRequest"
              @start="showAgentStart"
              @open-changes="openChanges"
              @open-in-changes="openInChanges"
            />
          </template>
        </WorkspaceTerminals>
      </template>
    </BaseSplitPanes>
  </section>
</template>
