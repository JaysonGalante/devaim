<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { describeModelWarning, describeSelection } from '#renderer/agents/index.ts';
import { useProjectTypes } from '#renderer/projects/index.ts';
import { formatRepositoryName } from '#renderer/settings/index.ts';
import { BaseButton, BaseIcon, BaseStatusMessage, BaseStepDialog, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { QuickPromptHandoff } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { useKeyHints } from '../../application/use-key-hints.ts';
import { useNewProject } from '../../application/use-new-project.ts';
import { useWorkList } from '../../application/use-work-list.ts';
import { useWorkReading } from '../../application/use-work-reading.ts';
import { describeWork } from '../../domain/work-choice.ts';
import ModelPanelView from '../ModelPanelView.vue';
import ProjectDefaults from './ProjectDefaults.vue';
import WorkflowStep from './WorkflowStep.vue';
import WorkStep from './WorkStep.vue';
import WorkSummary from './WorkSummary.vue';
import type { NextScreen } from './next-screen.ts';

// The dialog that creates a project, in two steps, while the screen draws it: what the user works on, then the type of the
// project and where it runs. closed says what to show next, once the focus is back where it was: the project created, or
// the section of Settings that the user asked for, or nothing.
const { folderId: initialFolderId, quickPrompt } = defineProps<{
  folderId: string | null;
  quickPrompt?: { promptId: string; handoff: QuickPromptHandoff };
}>();
const emit = defineEmits<{ closed: [next: NextScreen | null] }>();

const isOpen = shallowRef(true);
let next: NextScreen | null = null;

const projectTypes = useProjectTypes();
const keyHints = useKeyHints();
const { typed, rows, activeId, notice, readError } = useWorkList(quickPrompt?.handoff.title);
const { readingId, error: readingError, failures: readingFailures, read, forget } = useWorkReading();
const {
  work,
  suggestion,
  type,
  branchChoice: { repositoryOptions, repositoryId, repository, branch, branchProblem, suggestionError },
  usualRepository,
  agent,
  modelList,
  folderId,
  folderOptions,
  confluencePageUrl,
  isReady,
  isCreating,
  error,
  failures,
  start,
  create,
  createIfDecided,
} = useNewProject(initialFolderId, {
  quickPrompt,
  onCreated: ({ id }) => {
    closeFor({ kind: 'project', projectId: id });
  },
});

const isConfirming = shallowRef(false);
const createButton = useTemplateRef<ButtonHandle>('createButton');
// The user can move to another row while devaim reads an issue, and take it instead.
const isReadingActive = computed(() => readingId.value !== null && readingId.value === activeId.value);
// What a screen reader says, as the focus alone does not tell it.
const status = computed(() => {
  if (readingId.value !== null) return text('projects.newProject.loadingWork');
  return isConfirming.value && work.value ? describeWork(work.value.issue) : null;
});

const branchError = computed(
  () =>
    branchProblem.value ?? suggestionError.value ?? (type.value && !branch.value.trim() ? text('projects.newProject.missingBranch') : null),
);

watch(typed, forget);

// The content is out of reach while the project is created: the button takes the focus from the field that had it.
watch(isCreating, (creating) => {
  if (creating) createButton.value?.focus();
});

function closeFor(screen: NextScreen | null): void {
  next = screen;
  isOpen.value = false;
}

async function take(rowId: string, { isQuick = false } = {}): Promise<void> {
  const row = rows.value.find(({ id }) => id === rowId);
  if (!row || readingId.value === rowId) return;
  // Without a title, the row has nothing to give yet: the issues can still come.
  if (row.kind !== 'title' || row.title) activeId.value = rowId;
  const issue = await read(row, usualRepository.value?.id ?? '');
  if (!issue) return;
  start(issue);
  if (quickPrompt) type.value = 'free';
  isConfirming.value = true;
  if (isQuick && !quickPrompt) await createIfDecided(row.kind === 'assigned' ? row.suggestedType : null);
}

function submit(): void {
  if (isConfirming.value) void create();
  else void take(activeId.value);
}

if (quickPrompt) void take('title');
</script>

<template>
  <BaseStepDialog
    v-if="projectTypes && repository && usualRepository"
    v-model:open="isOpen"
    :title="text('common.newProject')"
    :step="isConfirming ? 2 : 1"
    :step-count="2"
    :key-hints="isConfirming ? keyHints.confirmation : keyHints.work"
    :is-busy="isCreating"
    @back="isConfirming = false"
    @submit="submit"
    @closed="emit('closed', next)"
  >
    <BaseStatusMessage is-visually-hidden :message="status" />
    <template v-if="isConfirming && work" #heading><WorkSummary :issue="work.issue" :type="type" /></template>
    <WorkflowStep
      v-if="isConfirming && work"
      v-model:type="type"
      v-model:confluence-page-url="confluencePageUrl"
      :project-types="projectTypes"
      :is-title-only="work.issue.source === 'none'"
      :suggestion="suggestion"
      :error="error"
      :failures="failures"
    >
      <template #defaults>
        <ProjectDefaults
          v-model:repository-id="repositoryId"
          v-model:branch="branch"
          v-model:folder-id="folderId"
          :repository-options="repositoryOptions"
          :repository="repository"
          :repository-name="formatRepositoryName(repository.path)"
          :branch-error="branchError"
          :unmatched-github-repo="work.unmatchedGithubRepo"
          :agent-label="describeSelection(agent, modelList)"
          :agent-warning="describeModelWarning(agent.model, modelList)"
          :folder-options="folderOptions"
          @open-repositories="closeFor({ kind: 'settings', sectionId: 'repository' })"
        >
          <template #modelPicker><ModelPanelView v-model="agent" :model-list="modelList" /></template>
        </ProjectDefaults>
      </template>
    </WorkflowStep>
    <WorkStep
      v-else
      v-model:typed="typed"
      v-model:active-id="activeId"
      :rows="rows"
      :is-title-only="quickPrompt !== undefined"
      :notice="notice"
      :assigned-error="readError"
      :repository-name="formatRepositoryName(usualRepository.path)"
      :reading-id="readingId"
      :error="readingError"
      :failures="readingFailures"
      @choose="take"
      @quick-start="take(activeId, { isQuick: true })"
      @open-accounts="closeFor({ kind: 'settings', sectionId: 'accounts' })"
    />
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" :is-busy="isCreating" @click="isOpen = false" />
      <BaseButton
        v-if="isConfirming"
        ref="createButton"
        :label="text(isCreating ? 'projects.newProject.creating' : 'projects.newProject.create')"
        variant="primary"
        size="regular"
        type="submit"
        :disabled="!isReady"
        :is-busy="isCreating"
      >
        <template #after><BaseIcon name="enter" /></template>
      </BaseButton>
      <BaseButton
        v-else
        :label="text(isReadingActive ? 'projects.newProject.loadingWork' : 'projects.newProject.continue')"
        variant="primary"
        size="regular"
        type="submit"
        :is-busy="isReadingActive"
      >
        <template #after><BaseIcon name="arrow-right" /></template>
      </BaseButton>
    </template>
  </BaseStepDialog>
</template>
