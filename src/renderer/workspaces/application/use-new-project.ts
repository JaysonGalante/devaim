import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject, nextTick, shallowRef } from 'vue';
import { type ModelSelection, describeModelChoices, isSelectionUnavailable, useModelList } from '#renderer/agents/index.ts';
import { PROJECT_GATEWAY, createProject, useDialogSave, useRevealFolder } from '#renderer/projects/index.ts';
import { SETTINGS_GATEWAY, settingsQuery } from '#renderer/settings/index.ts';
import type { IssuePreview, ModelList, Project, ProjectDraft, ProjectType } from '#shared/contract';
import { type TypeSuggestion, suggestType } from '../domain/suggested-type.ts';
import { identifyIssue } from '../domain/work-choice.ts';
import { type BranchChoice, useBranchChoice } from './use-branch-choice.ts';
import { useChoiceForIssue } from './use-choice-for-issue.ts';

export interface NewProject {
  // The issue that the project starts from, or null until the user picks one.
  readonly work: Readonly<Ref<IssuePreview | null>>;
  readonly suggestion: Readonly<Ref<TypeSuggestion | null>>;
  // The type that the user picked for this issue, or else the one that devaim suggests.
  readonly type: WritableComputedRef<ProjectType | null>;
  readonly branchChoice: BranchChoice;
  readonly agent: WritableComputedRef<ModelSelection>;
  readonly modelList: Readonly<Ref<ModelList>>;
  // The folder of the sidebar. An empty string is no folder.
  readonly folderId: Ref<string>;
  readonly confluencePageUrl: WritableComputedRef<string>;
  readonly isReady: Readonly<Ref<boolean>>;
  readonly isCreating: Readonly<Ref<boolean>>;
  // Why the project could not be created, until the next try, or another issue or repository.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  readonly start: (work: IssuePreview) => void;
  readonly create: () => Promise<void>;
  // Creates the project at once when nothing is left for the user to decide.
  readonly createIfDecided: () => Promise<void>;
}

// The second step of a new project: what devaim suggests for the issue, what the user changes, and the creation.
export function useNewProject(initialFolderId: string | null, { onCreated }: { onCreated: (project: Project) => void }): NewProject {
  const projects = inject(PROJECT_GATEWAY);
  const settingsGateway = inject(SETTINGS_GATEWAY);
  if (!projects || !settingsGateway)
    throw new Error('The projects and settings gateways are not provided: createRendererApp() provides them.');
  const data = { queryClient: useQueryClient(), projects, settings: settingsGateway };
  const { data: settings } = useQuery(settingsQuery(settingsGateway));
  const modelList = useModelList();
  const revealFolder = useRevealFolder();

  const work = shallowRef<IssuePreview | null>(null);
  const getIssueId = () => work.value && identifyIssue(work.value.issue);
  const suggestion = computed(() => work.value && suggestType(work.value.issue));
  const type = useChoiceForIssue<ProjectType | null>(getIssueId, () => suggestion.value?.type ?? null);
  const confluencePageUrl = useChoiceForIssue(getIssueId, () => '');
  const branchChoice = useBranchChoice({
    getIssue: () => work.value?.issue ?? null,
    getType: () => type.value,
    chooseInitialId: ({ defaultRepositoryId }) => defaultRepositoryId,
  });
  const pickedAgent = shallowRef<ModelSelection | null>(null);
  const agent = computed({
    get: (): ModelSelection =>
      pickedAgent.value ?? { model: settings.value?.defaultModel ?? null, variant: settings.value?.defaultVariant ?? null },
    set: (value) => {
      pickedAgent.value = value;
    },
  });
  const folderId = shallowRef(initialFolderId ?? '');

  const isReady = computed(() => work.value !== null && type.value !== null && branchChoice.isReady.value);
  const { isSaving, error, failures, save } = useDialogSave((draft: ProjectDraft) => createProject(data, draft), onSaved);
  const describePlace = () => `${getIssueId() ?? ''} ${branchChoice.repositoryId.value}`;
  const triedPlace = shallowRef<string | null>(null);

  function onSaved(project: Project): void {
    revealFolder(project.folderId);
    onCreated(project);
  }

  async function create(): Promise<void> {
    if (!work.value || !type.value || !isReady.value) return;
    triedPlace.value = describePlace();
    await save({
      issue: work.value.issue,
      type: type.value,
      repositoryId: branchChoice.repositoryId.value,
      branch: branchChoice.branch.value.trim(),
      // The model without an effort that it does not offer, as the dialog shows it.
      ...describeModelChoices(agent.value, modelList.value).selection,
      confluencePageUrl: confluencePageUrl.value,
      folderId: folderId.value || null,
    });
  }

  return {
    work,
    suggestion,
    type,
    branchChoice,
    agent,
    modelList,
    folderId,
    confluencePageUrl,
    isReady,
    isCreating: isSaving,
    error: computed(() => (triedPlace.value === describePlace() ? error.value : null)),
    failures,
    start: (next) => {
      work.value = next;
      if (next.matchedRepositoryId) branchChoice.repositoryId.value = next.matchedRepositoryId;
    },
    create,
    createIfDecided: async () => {
      // The branches of the issue come with the next draw.
      await nextTick();
      const isDecided = suggestion.value !== null && work.value?.unmatchedGithubRepo === null;
      if (isDecided && !isSelectionUnavailable(agent.value, modelList.value)) await create();
    },
  };
}
