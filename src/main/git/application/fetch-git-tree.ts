import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import type { ChangedFile, GitTree, Project, PullRequest } from '#shared/contract';
import { buildPullRequestStack, collectStackBranches } from '../domain/pull-request-stack.ts';

export interface GitHistoryGateway {
  resolveExistingRefs(worktreePath: string, branches: string[]): Promise<string[]>;
  fetchCommitGraph(worktreePath: string, refs: string[], baseBranch: string): Promise<string>;
  fetchDivergence(worktreePath: string, baseBranch: string): Promise<{ ahead: number; behind: number }>;
  fetchChangedFiles(worktreePath: string): Promise<ChangedFile[]>;
  fetchFileDiff(worktreePath: string, file: ChangedFile): Promise<string>;
}

export interface PullRequestGateway {
  fetchRepoName(repoPath: string): Promise<string | null>;
  listMyOpenPullRequests(repo: string): Promise<PullRequest[]>;
}

export async function fetchGitTree(
  { settings, git, github }: { settings: SettingsStore; git: GitHistoryGateway; github: PullRequestGateway },
  project: Project,
): Promise<GitTree> {
  const { path: repoPath, baseBranch } = findProjectRepository(settings.fetch(), project);
  const repo = await github.fetchRepoName(repoPath);
  const pullRequests = repo ? await github.listMyOpenPullRequests(repo) : [];
  const stack = buildPullRequestStack(pullRequests, { branch: project.branch, baseBranch });
  const refs = await git.resolveExistingRefs(project.worktreePath, collectStackBranches(stack.root));
  const [graph, divergence] = await Promise.all([
    git.fetchCommitGraph(project.worktreePath, refs, stack.baseBranch),
    git.fetchDivergence(project.worktreePath, stack.baseBranch),
  ]);
  return { repo, stack, graph, ...divergence };
}
