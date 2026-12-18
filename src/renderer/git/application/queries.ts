import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { type ProjectGateway, projectsQuery } from '#renderer/projects/index.ts';
import { type SettingsGateway, accountsQuery, settingsQuery } from '#renderer/settings/index.ts';
import { isSame, watchData, write } from '#renderer/shared/cache/index.ts';
import type { ChangedFile, GitTree, Project, Settings } from '#shared/contract';
import type { GitGateway } from './ports.ts';

export interface GitData {
  queryClient: QueryClient;
  git: GitGateway;
}

// What connectGit() watches: the git data of a project depends on the project, the repositories and the GitHub account.
export interface GitSources {
  queryClient: QueryClient;
  settings: SettingsGateway;
  projects: ProjectGateway;
}

const CHANGES_KEY = ['git', 'changes'] as const;
const DIFF_KEY = ['git', 'diff'] as const;
const TREE_KEY = ['git', 'tree'] as const;
// The repositories give the tree the base branch of each repository and the GitHub repository of its pull requests.
const REPOSITORY_FIELDS: ReadonlyArray<keyof Settings> = ['repositories', 'defaultRepositoryId'];

// Without a worktree, the main process reads the worktree of the project.
function buildChangesKey(projectId: string, worktreePath?: string) {
  return [...CHANGES_KEY, projectId, worktreePath ?? null] as const;
}

function buildDiffKey(projectId: string, file: ChangedFile, worktreePath?: string) {
  return [...DIFF_KEY, projectId, worktreePath ?? null, file] as const;
}

function buildTreeKey(projectId: string) {
  return [...TREE_KEY, projectId] as const;
}

// Each is read again each time it is asked for: the agent and the user change the files, the branches and the pull
// requests outside devaim.

// The files changed in a worktree of the project, its own or the worktree of a branch it tracks.
export function changesQuery(git: GitGateway, projectId: string, worktreePath?: string) {
  return queryOptions({ queryKey: buildChangesKey(projectId, worktreePath), queryFn: () => git.listChanges(projectId, worktreePath) });
}

export function diffQuery(git: GitGateway, projectId: string, file: ChangedFile, worktreePath?: string) {
  return queryOptions({
    queryKey: buildDiffKey(projectId, file, worktreePath),
    queryFn: () => git.fetchDiff(projectId, file, worktreePath),
  });
}

// The branches of the project, their pull requests on GitHub and the commits between them.
export function gitTreeQuery(git: GitGateway, projectId: string) {
  return queryOptions({ queryKey: buildTreeKey(projectId), queryFn: () => git.fetchGitTree(projectId) });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.

export async function readChanges({ queryClient, git }: GitData, projectId: string, worktreePath?: string): Promise<ChangedFile[]> {
  return write(queryClient, changesQuery(git, projectId, worktreePath).queryKey, await git.listChanges(projectId, worktreePath));
}

export async function readDiff(
  { queryClient, git }: GitData,
  projectId: string,
  file: ChangedFile,
  worktreePath?: string,
): Promise<string> {
  return write(queryClient, diffQuery(git, projectId, file, worktreePath).queryKey, await git.fetchDiff(projectId, file, worktreePath));
}

export async function readGitTree({ queryClient, git }: GitData, projectId: string): Promise<GitTree> {
  return write(queryClient, gitTreeQuery(git, projectId).queryKey, await git.fetchGitTree(projectId));
}

// Marks stale the git data that a change of a project, of the repositories or of the GitHub account changes, whether a
// change, an event or a read brought it, until the returned function is called.
export function connectGit({ queryClient, settings, projects }: GitSources): () => void {
  const stops = [
    watchData(queryClient, settingsQuery(settings).queryKey, (previous, next) =>
      REPOSITORY_FIELDS.some((field) => !isSame(previous[field], next[field])) ? [TREE_KEY] : [],
    ),
    watchData(queryClient, accountsQuery(settings).queryKey, (previous, next) => (isSame(previous.github, next.github) ? [] : [TREE_KEY])),
    watchData(queryClient, projectsQuery(projects).queryKey, findProjectsDependents),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

// The tree comes from the branch, the worktree, the repository and the tracked branches of the project. The main process
// reads the changes of the worktree of the project when none is given, and of a folder only while it is the worktree of
// the project or of a branch it tracks: a moved worktree, and a folder that left or joined the list, change their changes.
function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  return next.flatMap((project) => {
    const before = previous.find((candidate) => candidate.id === project.id);
    if (!before) return [];
    const [beforePaths, afterPaths] = [listWorktreePaths(before), listWorktreePaths(project)];
    const changedWorktrees = [
      ...(before.worktreePath === project.worktreePath ? [] : [null]),
      ...beforePaths.filter((worktreePath) => !afterPaths.includes(worktreePath)),
      ...afterPaths.filter((worktreePath) => !beforePaths.includes(worktreePath)),
    ];
    const hasTreeChanged =
      before.worktreePath !== project.worktreePath ||
      before.branch !== project.branch ||
      before.repositoryId !== project.repositoryId ||
      !isSame(before.branches ?? [], project.branches ?? []);
    return [
      ...changedWorktrees.flatMap((worktreePath) => [
        [...CHANGES_KEY, project.id, worktreePath],
        [...DIFF_KEY, project.id, worktreePath],
      ]),
      ...(hasTreeChanged ? [buildTreeKey(project.id)] : []),
    ];
  });
}

function listWorktreePaths(project: Project): string[] {
  return [project.worktreePath, ...(project.branches ?? []).map(({ worktreePath }) => worktreePath)];
}
