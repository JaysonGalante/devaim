import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { type ProjectGateway, projectsQuery } from '#renderer/projects/index.ts';
import { type SettingsGateway, accountsQuery, settingsQuery } from '#renderer/settings/index.ts';
import { isSame, watchData } from '#renderer/shared/cache/index.ts';
import type { Project, Settings } from '#shared/contract';
import type { FileChoice } from '../domain/changes-views.ts';
import type { GitGateway } from './ports.ts';

// What connectGit() watches: the git data of a project depends on the project, the repositories and the GitHub account.
export interface GitSources {
  queryClient: QueryClient;
  settings: SettingsGateway;
  projects: ProjectGateway;
}

const CHANGES_KEY = ['git', 'changes'] as const;
const DIFF_KEY = ['git', 'diff'] as const;
const PULL_REQUESTS_KEY = ['git', 'pull-requests'] as const;
const TREE_KEY = ['git', 'tree'] as const;
// The repositories give the base branch that the branches are compared with, and the GitHub repository of the pull requests.
const REPOSITORY_FIELDS: ReadonlyArray<keyof Settings> = ['repositories', 'defaultRepositoryId'];

// Without a worktree, the main process reads the worktree of the project.
function buildChangesKey(projectId: string, worktreePath?: string) {
  return [...CHANGES_KEY, projectId, worktreePath ?? null] as const;
}

// Only what tells a diff from another one: the letter of the file and its count of lines change with the diff itself.
function buildDiffKey(projectId: string, { file, scope }: FileChoice, worktreePath?: string) {
  const { path, previousPath = null, isUntracked } = file;
  return [...DIFF_KEY, projectId, worktreePath ?? null, scope, { path, previousPath, isUntracked }] as const;
}

function buildPullRequestsKey(projectId: string, worktreePath?: string) {
  return [...PULL_REQUESTS_KEY, projectId, worktreePath ?? null] as const;
}

function buildTreeKey(projectId: string) {
  return [...TREE_KEY, projectId] as const;
}

// Each is read again each time it is asked for: the agent and the user change the files, the branches and the pull
// requests outside devaim.

// What changed in a worktree of the project, its own or the worktree of a branch it tracks: the files not committed yet,
// and what the commits of the branch change.
export function changesQuery(git: GitGateway, projectId: string, worktreePath?: string) {
  return queryOptions({ queryKey: buildChangesKey(projectId, worktreePath), queryFn: () => git.fetchChanges(projectId, worktreePath) });
}

export function diffQuery(git: GitGateway, projectId: string, choice: FileChoice, worktreePath?: string) {
  return queryOptions({
    queryKey: buildDiffKey(projectId, choice, worktreePath),
    queryFn: () => git.fetchDiff(projectId, choice.file, choice.scope, worktreePath),
  });
}

// The pull requests of the branch of a worktree, in any state, the newest first.
export function pullRequestsQuery(git: GitGateway, projectId: string, worktreePath?: string) {
  return queryOptions({
    queryKey: buildPullRequestsKey(projectId, worktreePath),
    queryFn: () => git.fetchPullRequests(projectId, worktreePath),
  });
}

// The branches of the project, their pull requests on GitHub and the commits between them.
export function gitTreeQuery(git: GitGateway, projectId: string) {
  return queryOptions({ queryKey: buildTreeKey(projectId), queryFn: () => git.fetchGitTree(projectId) });
}

// Marks stale the git data that a change of a project, of the repositories or of the GitHub account changes, whether a
// change, an event or a read brought it, until the returned function is called.
export function connectGit({ queryClient, settings, projects }: GitSources): () => void {
  const stops = [
    watchData(queryClient, settingsQuery(settings).queryKey, (previous, next) =>
      REPOSITORY_FIELDS.some((field) => !isSame(previous[field], next[field])) ? [TREE_KEY, PULL_REQUESTS_KEY, CHANGES_KEY, DIFF_KEY] : [],
    ),
    watchData(queryClient, accountsQuery(settings).queryKey, (previous, next) =>
      isSame(previous.github, next.github) ? [] : [TREE_KEY, PULL_REQUESTS_KEY],
    ),
    watchData(queryClient, projectsQuery(projects).queryKey, findProjectsDependents),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

// The tree and the pull requests come from the branch, the worktree, the repository and the tracked branches of the
// project. The main process reads the changes of the worktree of the project when none is given, and of a folder only
// while it is the worktree of the project or of a branch it tracks. It compares them with the base branch of the
// repository. So a moved worktree, a folder that left or joined the list, and another repository change the changes.
function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  return next.flatMap((project) => {
    const before = previous.find((candidate) => candidate.id === project.id);
    if (!before) return [];
    const hasOwnChanged = before.worktreePath !== project.worktreePath || before.repositoryId !== project.repositoryId;
    const changedWorktrees = [...(hasOwnChanged ? [null] : []), ...listChangedWorktrees(listWorktrees(before), listWorktrees(project))];
    const hasTreeChanged = hasOwnChanged || before.branch !== project.branch || !isSame(before.branches ?? [], project.branches ?? []);
    return [
      ...changedWorktrees.flatMap((worktreePath) => [
        [...CHANGES_KEY, project.id, worktreePath],
        [...DIFF_KEY, project.id, worktreePath],
      ]),
      ...(hasTreeChanged ? [buildTreeKey(project.id), [...PULL_REQUESTS_KEY, project.id]] : []),
    ];
  });
}

// The repository of each worktree of a project: an empty text stands for the default one.
type Worktrees = ReadonlyMap<string, string>;

function listWorktrees({ worktreePath, repositoryId, branches = [] }: Project): Worktrees {
  return new Map([...branches, { worktreePath, repositoryId }].map((branch) => [branch.worktreePath, branch.repositoryId ?? '']));
}

function listChangedWorktrees(before: Worktrees, after: Worktrees): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter((worktreePath) => before.get(worktreePath) !== after.get(worktreePath));
}
