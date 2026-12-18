import type { Project, ProjectFolder } from '#shared/contract';

// A project the main process sends replaces the one with its id, or comes first when the list does not have it yet.
export function upsertProject(projects: readonly Project[], project: Project): Project[] {
  return projects.some(({ id }) => id === project.id) ? replaceProject(projects, project) : [project, ...projects];
}

// A project a change returns replaces the one with its id, and is never added.
export function replaceProject(projects: readonly Project[], project: Project): Project[] {
  return projects.map((candidate) => (candidate.id === project.id ? project : candidate));
}

// A project just created comes first, unless an event of the main process already brought it, newer.
export function addProject(projects: readonly Project[], project: Project): Project[] {
  return projects.some(({ id }) => id === project.id) ? [...projects] : [project, ...projects];
}

export function removeProject(projects: readonly Project[], projectId: string): Project[] {
  return projects.filter(({ id }) => id !== projectId);
}

export function listRemovedProjectIds(projects: readonly Project[], remainingProjects: readonly Project[]): string[] {
  const remainingIds = new Set(remainingProjects.map(({ id }) => id));
  return projects.map(({ id }) => id).filter((id) => !remainingIds.has(id));
}

export function replaceFolder(folders: readonly ProjectFolder[], folder: ProjectFolder): ProjectFolder[] {
  return folders.map((candidate) => (candidate.id === folder.id ? folder : candidate));
}
