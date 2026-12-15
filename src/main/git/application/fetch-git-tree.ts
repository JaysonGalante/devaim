import path from 'node:path';
import { listAllProjectBranches } from '#main/projects/domain/tracked-branches.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findProjectRepository, findRepository } from '#main/settings/domain/repositories.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { ChangedFile, GitTree, GitTreeGroup, Project, PullRequest } from '#shared/contract';
import { buildPullRequestForest, collectForestBranches } from '../domain/pull-request-stack.ts';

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
  {
    settings,
    git,
    github,
    system,
  }: {
    settings: SettingsStore;
    git: GitHistoryGateway;
    github: PullRequestGateway;
    system: Pick<SystemGateway, 'fileExists'>;
  },
  project: Project,
): Promise<GitTree> {
  const currentSettings = settings.fetch();
  const allBranches = listAllProjectBranches(project, currentSettings);
  const branchesByRepo = new Map<string, typeof allBranches>();
  for (const branch of allBranches) {
    const group = branchesByRepo.get(branch.repositoryId) ?? [];
    group.push(branch);
    branchesByRepo.set(branch.repositoryId, group);
  }

  const groups: GitTreeGroup[] = [];
  for (const [repositoryId, repoBranches] of branchesByRepo) {
    const repository = findRepository(currentSettings, repositoryId);
    const repo = await github.fetchRepoName(repository.path);
    const pullRequests = repo ? await github.listMyOpenPullRequests(repo) : [];
    const forest = buildPullRequestForest(pullRequests, {
      baseBranch: repository.baseBranch,
      branches: repoBranches.map((entry) => ({
        branch: entry.branch,
        worktreePath: entry.worktreePath,
        isCurrent: entry.isPrimary,
        isAgentActive: entry.isAgentActive,
        isGone: !system.fileExists(entry.worktreePath),
      })),
    });
    const existingWorktree = repoBranches.find((entry) => system.fileExists(entry.worktreePath))?.worktreePath ?? repository.path;
    const allRefs = collectForestBranches(forest.roots);
    const refs = await git.resolveExistingRefs(existingWorktree, allRefs).catch(() => []);
    const [graph, divergence] = await Promise.all([
      git.fetchCommitGraph(existingWorktree, refs, forest.baseBranch).catch(() => ''),
      git.fetchDivergence(existingWorktree, forest.baseBranch).catch(() => ({ ahead: 0, behind: 0 })),
    ]);
    groups.push({
      repositoryId,
      repositoryName: formatRepoName(repository.path),
      repo,
      baseBranch: forest.baseBranch,
      roots: forest.roots,
      graph,
      ...divergence,
    });
  }

  const primaryGroup = groups[0]!;
  const primaryRepo = findProjectRepository(currentSettings, project);
  const primaryStack = {
    baseBranch: primaryGroup.baseBranch,
    root: primaryGroup.roots[0] ?? {
      branch: project.branch,
      pullRequest: null,
      isCurrent: true,
      children: [],
    },
  };
  return {
    repo: primaryGroup.repo,
    stack: { ...primaryStack, baseBranch: primaryGroup.baseBranch || primaryRepo.baseBranch },
    graph: primaryGroup.graph,
    ahead: primaryGroup.ahead,
    behind: primaryGroup.behind,
    groups,
  };
}

function formatRepoName(repoPath: string): string {
  return path.basename(repoPath.replace(/[/\\]+$/, '')) || repoPath;
}
