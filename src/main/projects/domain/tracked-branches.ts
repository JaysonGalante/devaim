import path from 'node:path';
import type { Project, Settings, TrackedBranch } from '#shared/contract';
import { findRepository } from '#main/settings/domain/repositories.ts';

export const BRANCHES_FILE = 'branches.json';

export interface ParsedBranchEntry {
  branch: string;
  worktreePath: string;
  repositoryPath?: string;
}

export interface ProjectBranchEntry {
  branch: string;
  worktreePath: string;
  repositoryId: string;
  isPrimary: boolean;
  isAgentActive: boolean;
}

export function parseBranchesFile(content: string | null, baseWorktreePath?: string): ParsedBranchEntry[] {
  if (!content) return [];
  try {
    const parsed = JSON.parse(content) as unknown;
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { branches?: unknown }).branches)
        ? (parsed as { branches: unknown[] }).branches
        : [];
    const results: ParsedBranchEntry[] = [];
    for (const entry of rawList) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const branch = typeof record.branch === 'string' ? record.branch.trim() : '';
      const rawWorktreePath = typeof record.worktreePath === 'string' ? record.worktreePath.trim() : '';
      const rawRepositoryPath = typeof record.repositoryPath === 'string' ? record.repositoryPath.trim() : undefined;
      if (!branch || !rawWorktreePath) continue;
      const worktreePath = baseWorktreePath ? path.resolve(baseWorktreePath, rawWorktreePath) : rawWorktreePath;
      const repositoryPath = rawRepositoryPath
        ? baseWorktreePath
          ? path.resolve(baseWorktreePath, rawRepositoryPath)
          : rawRepositoryPath
        : undefined;
      results.push({ branch, worktreePath, ...(repositoryPath && { repositoryPath }) });
    }
    return results;
  } catch {
    return [];
  }
}

export function listAllProjectBranches(
  project: Project,
  settings: Pick<Settings, 'repositories' | 'defaultRepositoryId'>,
): ProjectBranchEntry[] {
  const primaryRepoId = findRepository(settings, project.repositoryId).id;
  const extras = (project.branches ?? []).filter((entry) => normalizePath(entry.worktreePath) !== normalizePath(project.worktreePath));
  const hasActiveExtra = extras.some((entry) => entry.isAgentActive);
  return [
    {
      branch: project.branch,
      worktreePath: project.worktreePath,
      repositoryId: primaryRepoId,
      isPrimary: true,
      isAgentActive: !hasActiveExtra,
    },
    ...extras.map((entry) => ({
      branch: entry.branch,
      worktreePath: entry.worktreePath,
      repositoryId: findRepository(settings, entry.repositoryId).id,
      isPrimary: false,
      isAgentActive: Boolean(entry.isAgentActive),
    })),
  ];
}

// Finds the branch of a worktree among those of the project, and no other: the window must not read any folder.
export function findProjectBranch(
  project: Project,
  settings: Pick<Settings, 'repositories' | 'defaultRepositoryId'>,
  worktreePath = project.worktreePath,
): ProjectBranchEntry {
  const branch = listAllProjectBranches(project, settings).find(
    (candidate) => normalizePath(candidate.worktreePath) === normalizePath(worktreePath),
  );
  if (!branch) throw new Error(`The folder ${worktreePath} does not belong to this project.`);
  return branch;
}

export function mergeTrackedBranches(existing: TrackedBranch[], incoming: TrackedBranch[], primaryWorktreePath: string): TrackedBranch[] {
  const primaryKey = normalizePath(primaryWorktreePath);
  const byWorktree = new Map<string, TrackedBranch>();
  for (const entry of existing) {
    const key = normalizePath(entry.worktreePath);
    if (key !== primaryKey) byWorktree.set(key, entry);
  }
  for (const entry of incoming) {
    const key = normalizePath(entry.worktreePath);
    if (key === primaryKey) continue;
    const previous = byWorktree.get(key);
    byWorktree.set(key, {
      ...entry,
      isAgentActive: entry.isAgentActive ?? previous?.isAgentActive ?? false,
    });
  }
  return [...byWorktree.values()];
}

export function markActiveWorktree(existing: TrackedBranch[], activeEntry: TrackedBranch, primaryWorktreePath: string): TrackedBranch[] {
  const primaryKey = normalizePath(primaryWorktreePath);
  const activeKey = normalizePath(activeEntry.worktreePath);
  const merged =
    activeKey === primaryKey ? existing : mergeTrackedBranches(existing, [{ ...activeEntry, isAgentActive: true }], primaryWorktreePath);
  return merged.map((entry) => ({
    ...entry,
    isAgentActive: normalizePath(entry.worktreePath) === activeKey,
  }));
}

export function removeBranchFromFileContent(content: string | null, worktreePath: string, baseWorktreePath?: string): string | null {
  if (!content) return null;
  const entries = parseBranchesFile(content, baseWorktreePath);
  const targetKey = normalizePath(worktreePath);
  const remaining = entries.filter((entry) => normalizePath(entry.worktreePath) !== targetKey);
  if (remaining.length === entries.length) return null;
  return `${JSON.stringify({ branches: remaining }, null, 2)}\n`;
}

export function normalizePath(filePath: string): string {
  return path.resolve(filePath);
}
