import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { type ProjectGateway, projectsQuery } from '#renderer/projects/index.ts';
import { type SettingsGateway, accountsQuery, settingsQuery } from '#renderer/settings/index.ts';
import { isSame, watchData } from '#renderer/shared/cache/index.ts';
import type { ChangesPlace, Project, Settings } from '#shared/contract';
import type { FileChoice } from '../domain/changes-views.ts';
import type { GitGateway } from './ports.ts';
import { readWithinReviewDeadline } from './viewed-queries.ts';

// What connectGit() watches: the git data of a project depends on the project, the repositories and the GitHub account.
export interface GitSources {
  queryClient: QueryClient;
  settings: SettingsGateway;
  projects: ProjectGateway;
}

const BRANCHES_KEY = ['git', 'branches'] as const;
const UNCOMMITTED_COUNTS_KEY = ['git', 'uncommitted-counts'] as const;
const CHANGES_KEY = ['git', 'changes'] as const;
const DIFF_KEY = ['git', 'diff'] as const;
const PULL_REQUESTS_KEY = ['git', 'pull-requests'] as const;
const REPOSITORY_PULL_REQUESTS_KEY = ['git', 'repository-pull-requests'] as const;
const TREE_KEY = ['git', 'tree'] as const;
// The repositories give the base branch that the branches are compared with, and the GitHub repository of the pull requests.
const REPOSITORY_FIELDS: ReadonlyArray<keyof Settings> = ['repositories', 'defaultRepositoryId'];

// Without a worktree, the main process reads the worktree of the project. The worktree comes first: what changes there marks its
// changes, whatever they are compared with.
function buildPlaceKey({ worktreePath, outside, stackedOn }: ChangesPlace = {}) {
  return [worktreePath ?? null, { outside, stackedOn }] as const;
}

function buildChangesKey(projectId: string, place?: ChangesPlace) {
  return [...CHANGES_KEY, projectId, ...buildPlaceKey(place)] as const;
}

// Only what tells a diff from another one: the letter of the file and its count of lines change with the diff itself.
function buildDiffKey(projectId: string, { file, scope }: FileChoice, place?: ChangesPlace) {
  const { path, previousPath = null, isUntracked } = file;
  return [...DIFF_KEY, projectId, ...buildPlaceKey(place), scope, { path, previousPath, isUntracked }] as const;
}

function buildPullRequestsKey(projectId: string) {
  return [...PULL_REQUESTS_KEY, projectId] as const;
}

function buildBranchesKey(projectId: string) {
  return [...BRANCHES_KEY, projectId] as const;
}

function buildTreeKey(projectId: string) {
  return [...TREE_KEY, projectId] as const;
}

// Each is read again each time it is asked for: the agent and the user change the files, the branches and the pull
// requests outside devaim.

// The branches of the project, with their commits and the one that each is stacked on.
export function branchesQuery(git: GitGateway, projectId: string) {
  return queryOptions({ queryKey: buildBranchesKey(projectId), queryFn: () => git.fetchBranches(projectId) });
}

// How many files are not committed yet in each worktree of the project.
export function uncommittedCountsQuery(git: GitGateway, projectId: string) {
  return queryOptions({ queryKey: [...UNCOMMITTED_COUNTS_KEY, projectId] as const, queryFn: () => git.countUncommittedFiles(projectId) });
}

// What changed in a worktree of the project, its own or the worktree of a branch it tracks: the files not committed yet,
// and what the commits of the branch change.
export function changesQuery(git: GitGateway, projectId: string, place?: ChangesPlace) {
  return queryOptions({ queryKey: buildChangesKey(projectId, place), queryFn: () => git.fetchChanges(projectId, place) });
}

export function diffQuery(git: GitGateway, projectId: string, choice: FileChoice, place?: ChangesPlace, branch?: string) {
  return queryOptions({
    queryKey: [...buildDiffKey(projectId, choice, place), ...(branch === undefined ? [] : [branch])],
    queryFn: async () => {
      const startedAt = performance.now();
      const diff = await readWithinReviewDeadline(git.fetchDiff(projectId, choice.file, choice.scope, place));
      return { diff, startedAt };
    },
  });
}

// The pull requests of the project in each of its repositories, the newest first: those of its branches, in any state, and the
// open ones of the user in a stack with them.
export function pullRequestsQuery(git: GitGateway, projectId: string) {
  return queryOptions({ queryKey: buildPullRequestsKey(projectId), queryFn: () => git.fetchPullRequests(projectId) });
}

// The last pull requests of the branches that every project has in a repository. Null when it is not on GitHub, or without the
// GitHub CLI.
export function repositoryPullRequestsQuery(git: GitGateway, repositoryId: string) {
  return queryOptions({
    queryKey: [...REPOSITORY_PULL_REQUESTS_KEY, repositoryId] as const,
    queryFn: () => git.fetchRepositoryPullRequests(repositoryId),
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
      REPOSITORY_FIELDS.some((field) => !isSame(previous[field], next[field]))
        ? [TREE_KEY, BRANCHES_KEY, PULL_REQUESTS_KEY, REPOSITORY_PULL_REQUESTS_KEY, CHANGES_KEY, DIFF_KEY]
        : [],
    ),
    watchData(queryClient, accountsQuery(settings).queryKey, (previous, next) =>
      isSame(previous.github, next.github) ? [] : [TREE_KEY, PULL_REQUESTS_KEY, REPOSITORY_PULL_REQUESTS_KEY],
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
// The pull requests of a repository are those of every project there, so a new project changes them too.
function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  const findBefore = ({ id }: Project) => previous.find((candidate) => candidate.id === id);
  const haveBranchesChanged = next.some((project) => {
    const before = findBefore(project);
    return !before || hasTreeChanged(before, project);
  });
  const ofProjects = next.flatMap((project) => {
    const before = findBefore(project);
    if (!before) return [];
    const changedWorktrees = [
      ...(hasOwnWorktreeChanged(before, project) ? [null] : []),
      ...listChangedWorktrees(listWorktrees(before), listWorktrees(project)),
    ];
    return [
      ...changedWorktrees.flatMap((worktreePath) => [
        [...CHANGES_KEY, project.id, worktreePath],
        [...DIFF_KEY, project.id, worktreePath],
      ]),
      ...(hasTreeChanged(before, project)
        ? [buildTreeKey(project.id), buildBranchesKey(project.id), buildPullRequestsKey(project.id)]
        : []),
    ];
  });
  return [...ofProjects, ...(haveBranchesChanged ? [REPOSITORY_PULL_REQUESTS_KEY] : [])];
}

function hasOwnWorktreeChanged(before: Project, after: Project): boolean {
  return before.worktreePath !== after.worktreePath || before.repositoryId !== after.repositoryId;
}

function hasTreeChanged(before: Project, after: Project): boolean {
  return hasOwnWorktreeChanged(before, after) || before.branch !== after.branch || !isSame(before.branches ?? [], after.branches ?? []);
}

// The repository of each worktree of a project: an empty text stands for the default one.
type Worktrees = ReadonlyMap<string, string>;

function listWorktrees({ worktreePath, repositoryId, branches = [] }: Project): Worktrees {
  return new Map([...branches, { worktreePath, repositoryId }].map((branch) => [branch.worktreePath, branch.repositoryId ?? '']));
}

function listChangedWorktrees(before: Worktrees, after: Worktrees): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter((worktreePath) => before.get(worktreePath) !== after.get(worktreePath));
}
