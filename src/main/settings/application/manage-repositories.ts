import crypto from 'node:crypto';
import type { Project, RepositoryDraft, Settings } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { findRepositoryById, hasRepositoryWithPath, normalizeRepositoryDraft, resolveProjectRepositoryId } from '../domain/repositories.ts';
import type { SettingsStore } from './ports.ts';

interface RepositoryDependencies {
  settings: SettingsStore;
  projects: { fetchAll(): Project[]; update?(id: string, changes: Partial<Project>): Project };
}

export function addRepository({ settings }: Pick<RepositoryDependencies, 'settings'>, draft: RepositoryDraft): Settings {
  const normalized = normalizeRepositoryDraft(draft);
  const current = settings.fetch();
  if (hasRepositoryWithPath(current.repositories, normalized.path)) {
    throw new UserFacingError('errors.repositories.duplicatePath', { path: normalized.path });
  }
  const next = [...current.repositories, { id: crypto.randomUUID(), ...normalized }];
  return settings.saveRepositories(next, current.defaultRepositoryId);
}

export function updateRepository(
  { settings }: Pick<RepositoryDependencies, 'settings'>,
  repositoryId: string,
  draft: RepositoryDraft,
): Settings {
  const normalized = normalizeRepositoryDraft(draft);
  const current = settings.fetch();
  if (!findRepositoryById(current, repositoryId)) throw new Error(`Unknown repository ${repositoryId}.`);
  if (hasRepositoryWithPath(current.repositories, normalized.path, { excludingId: repositoryId })) {
    throw new UserFacingError('errors.repositories.duplicatePath', { path: normalized.path });
  }
  const next = current.repositories.map((repository) => (repository.id === repositoryId ? { ...repository, ...normalized } : repository));
  return settings.saveRepositories(next, current.defaultRepositoryId);
}

export function removeRepository({ settings, projects }: RepositoryDependencies, repositoryId: string): Settings {
  const current = settings.fetch();
  if (!findRepositoryById(current, repositoryId)) throw new Error(`Unknown repository ${repositoryId}.`);
  if (repositoryId === current.defaultRepositoryId) throw new UserFacingError('errors.repositories.cannotRemoveDefault');
  const projectCount = projects
    .fetchAll()
    .filter(
      (project) =>
        resolveProjectRepositoryId(project, current) === repositoryId ||
        (project.branches ?? []).some((branch) => branch.repositoryId === repositoryId),
    ).length;
  if (projectCount === 1) throw new UserFacingError('errors.repositories.inUseOne');
  if (projectCount > 1) throw new UserFacingError('errors.repositories.inUseMany', { count: projectCount });
  const next = current.repositories.filter((repository) => repository.id !== repositoryId);
  return settings.saveRepositories(next, current.defaultRepositoryId);
}

export function setDefaultRepository(
  { settings, projects }: Pick<RepositoryDependencies, 'settings'> & Partial<Pick<RepositoryDependencies, 'projects'>>,
  repositoryId: string,
): Settings {
  const current = settings.fetch();
  if (!findRepositoryById(current, repositoryId)) throw new Error(`Unknown repository ${repositoryId}.`);
  if (projects?.update) {
    for (const project of projects.fetchAll()) {
      if (project.repositoryId === undefined) {
        projects.update(project.id, { repositoryId: resolveProjectRepositoryId(project, current) });
      }
    }
  }
  return settings.saveRepositories(current.repositories, repositoryId);
}
