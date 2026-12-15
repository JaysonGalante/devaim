import path from 'node:path';
import type { Repository, RepositoryDraft, Settings } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export const DEFAULT_REPOSITORY_ID = 'default';

export interface StoredRepositoryFields {
  repoPath?: string;
  worktreeDir?: string;
  baseBranch?: string;
  setupCommand?: string;
  repositories?: Repository[];
  defaultRepositoryId?: string;
}

export function resolveRepositories(
  stored: StoredRepositoryFields,
  homedir: string,
): { repositories: Repository[]; defaultRepositoryId: string } {
  const entries = (stored.repositories ?? []).filter(
    (entry) =>
      entry && typeof entry.id === 'string' && entry.id.trim() !== '' && typeof entry.path === 'string' && entry.path.trim() !== '',
  );
  if (entries.length > 0) {
    const repositories = entries.map((entry) => ({
      id: entry.id,
      path: entry.path,
      worktreeDir: entry.worktreeDir || `${entry.path}-worktrees`,
      baseBranch: entry.baseBranch || 'dev',
      setupCommand: entry.setupCommand ?? '',
    }));
    const defaultRepositoryId = repositories.some((repo) => repo.id === stored.defaultRepositoryId)
      ? stored.defaultRepositoryId!
      : repositories[0]!.id;
    return { repositories, defaultRepositoryId };
  }
  const repoPath = stored.repoPath ?? path.join(homedir, 'git', 'platform');
  return {
    repositories: [
      {
        id: DEFAULT_REPOSITORY_ID,
        path: repoPath,
        worktreeDir: stored.worktreeDir ?? `${repoPath}-worktrees`,
        baseBranch: stored.baseBranch ?? 'dev',
        setupCommand: stored.setupCommand ?? './utils/devenv/scripts/setup-worktree.sh',
      },
    ],
    defaultRepositoryId: DEFAULT_REPOSITORY_ID,
  };
}

export function findRepository(settings: Pick<Settings, 'repositories' | 'defaultRepositoryId'>, repositoryId?: string | null): Repository {
  const resolvedId = repositoryId ?? settings.defaultRepositoryId;
  return (
    settings.repositories.find((repository) => repository.id === resolvedId) ??
    settings.repositories.find((repository) => repository.id === settings.defaultRepositoryId) ??
    settings.repositories[0]!
  );
}

export function findRepositoryById(settings: Pick<Settings, 'repositories'>, repositoryId: string): Repository | undefined {
  return settings.repositories.find((repository) => repository.id === repositoryId);
}

export function resolveProjectRepositoryId(
  project: { repositoryId?: string },
  settings: Pick<Settings, 'repositories' | 'defaultRepositoryId'>,
): string {
  if (project.repositoryId) return findRepository(settings, project.repositoryId).id;
  return (findRepositoryById(settings, DEFAULT_REPOSITORY_ID) ?? findRepository(settings)).id;
}

export function findProjectRepository(
  settings: Pick<Settings, 'repositories' | 'defaultRepositoryId'>,
  project: { repositoryId?: string },
): Repository {
  return findRepository(settings, resolveProjectRepositoryId(project, settings));
}

export function normalizeRepositoryDraft(draft: RepositoryDraft): RepositoryDraft {
  const normalized: RepositoryDraft = {
    path: draft.path.trim(),
    worktreeDir: draft.worktreeDir.trim(),
    baseBranch: draft.baseBranch.trim(),
    setupCommand: draft.setupCommand.trim(),
  };
  if (!normalized.path) throw new UserFacingError('errors.repositories.missingPath');
  if (!normalized.worktreeDir) throw new UserFacingError('errors.repositories.missingWorktreeDir');
  if (!normalized.baseBranch) throw new UserFacingError('errors.repositories.missingBaseBranch');
  return normalized;
}

export function hasRepositoryWithPath(
  repositories: Repository[],
  repoPath: string,
  { excludingId }: { excludingId?: string } = {},
): boolean {
  const target = normalizePathKey(repoPath);
  return repositories.some((repository) => repository.id !== excludingId && normalizePathKey(repository.path) === target);
}

function normalizePathKey(repoPath: string): string {
  return path.resolve(repoPath);
}
