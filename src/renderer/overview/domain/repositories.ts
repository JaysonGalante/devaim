import type { Project } from '#shared/contract';

// The repositories where the projects have a branch, once each.
export function listRepositoryIds(projects: ReadonlyArray<Pick<Project, 'repositoryId' | 'branches'>>): string[] {
  const ids = projects.flatMap(({ repositoryId, branches = [] }) => [repositoryId, ...branches.map((branch) => branch.repositoryId)]);
  return [...new Set(ids)].filter((id) => id !== undefined);
}
