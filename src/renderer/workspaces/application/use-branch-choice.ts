import { keepPreviousData, useQuery } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject } from 'vue';
import { ISSUE_GATEWAY, branchSuggestionsQuery } from '#renderer/issues/index.ts';
import { SETTINGS_GATEWAY, formatRepositoryName, settingsQuery } from '#renderer/settings/index.ts';
import type { Issue, ProjectType, Repository } from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';
import { type RepositoryChoices, describeBranchProblem, findRepository } from '../domain/branch-choice.ts';
import { identifyIssue } from '../domain/work-choice.ts';
import { useChoiceForIssue } from './use-choice-for-issue.ts';

export interface RepositoryOption {
  readonly value: string;
  readonly label: string;
}

export interface BranchChoice {
  readonly repositoryOptions: Readonly<Ref<readonly RepositoryOption[]>>;
  readonly repositoryId: Ref<string>;
  readonly repository: Readonly<Ref<Repository | undefined>>;
  // The branch that the user typed, or else the one that devaim suggests for the repository.
  readonly branch: WritableComputedRef<string>;
  readonly branchProblem: Readonly<Ref<Text | null>>;
  // Why devaim cannot suggest a branch, until the user types one.
  readonly suggestionError: Readonly<Ref<unknown>>;
  // Whether a project can be created on the branch, as far as the window can tell.
  readonly isReady: Readonly<Ref<boolean>>;
}

const NO_REPOSITORIES: RepositoryChoices = { repositories: [], defaultRepositoryId: '' };

// The repository and the branch of a project to create or to move. A branch that the user typed stays when the repository
// or the type changes, but another issue brings its own. The issue and the type are null until the user picks them: devaim
// then suggests no branch. getDefaultId gives the repository of the issue, until the user picks another one for it.
export function useBranchChoice({
  getIssue,
  getType,
  getDefaultId,
}: {
  getIssue: () => Issue | null;
  getType: () => ProjectType | null;
  getDefaultId: (choices: RepositoryChoices) => string;
}): BranchChoice {
  const issues = inject(ISSUE_GATEWAY);
  const settingsGateway = inject(SETTINGS_GATEWAY);
  if (!issues || !settingsGateway) throw new Error('The issues and settings gateways are not provided: createRendererApp() provides them.');
  const { data: settings } = useQuery(settingsQuery(settingsGateway));
  const choices = computed((): RepositoryChoices => settings.value ?? NO_REPOSITORIES);
  const issueId = computed(() => {
    const issue = getIssue();
    return issue && identifyIssue(issue);
  });
  const repositoryId = useChoiceForIssue(
    () => issueId.value,
    () => getDefaultId(choices.value),
  );
  const typedBranch = useChoiceForIssue<string | null>(
    () => issueId.value,
    () => null,
  );

  // While devaim suggests the branch of another repository, which takes a moment, the last one stays, but it is not ready.
  const {
    data: suggestions,
    error,
    isPlaceholderData,
  } = useQuery(computed(() => ({ ...branchSuggestionsQuery(issues, getIssue(), repositoryId.value), placeholderData: keepPreviousData })));

  const repository = computed(() => findRepository(repositoryId.value, choices.value));
  const branch = computed({
    get: () => {
      const type = getType();
      return typedBranch.value ?? (type && suggestions.value?.[type]) ?? '';
    },
    set: (value) => {
      typedBranch.value = value;
    },
  });
  const branchProblem = computed(() => (repository.value ? describeBranchProblem(branch.value, repository.value) : null));

  return {
    repositoryOptions: computed(() =>
      choices.value.repositories.map(({ id, path, baseBranch }) => ({
        value: id,
        label: `${formatRepositoryName(path)} (${baseBranch}) — ${path}`,
      })),
    ),
    repositoryId,
    repository,
    branch,
    branchProblem,
    suggestionError: computed(() => (typedBranch.value === null ? error.value : null)),
    isReady: computed(
      () => branch.value.trim() !== '' && branchProblem.value === null && (typedBranch.value !== null || !isPlaceholderData.value),
    ),
  };
}
