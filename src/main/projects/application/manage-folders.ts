import crypto from 'node:crypto';
import { stopTasksOnProjectDeletion } from '#main/scheduling/application/scheduled-tasks.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation, ConfirmationRequest } from '#main/shared/infrastructure/confirmation-dialog.ts';
import { stopProjectTerminals } from '#main/terminals/application/project-terminals.ts';
import type { FolderChanges, FolderDeletion, FolderDraft, Project, ProjectDeletionFailure, ProjectFolder } from '#shared/contract';
import { type TranslatableText, decodeErrorMessage, encodeErrorMessage, text } from '#shared/errors.ts';
import { type Language, translate } from '#shared/i18n/translate.ts';
import { assertFolderMove, buildFolder, buildFolderName, listFolderIdsDeepestFirst } from '../domain/project-folder.ts';
import { type StoppedProjectDeletionDependencies, deleteStoppedProject } from './delete-stopped-project.ts';
import type { FolderRepository, ProjectTaskProcesses, ProjectTasks, ProjectTerminals } from './ports.ts';

const MAX_LISTED_PROJECTS = 10;

interface FolderDependencies extends StoppedProjectDeletionDependencies {
  folders: FolderRepository;
  settings: Pick<SettingsStore, 'fetch' | 'fetchAppLanguage'>;
  terminals: ProjectTerminals;
  tasks: ProjectTasks;
  taskProcesses: ProjectTaskProcesses;
  confirmation: Confirmation;
}

interface ProjectInside {
  project: Project;
  name: string;
  uncommittedCount: number;
}

export function createFolder(dependencies: Pick<FolderDependencies, 'folders'>, draft: FolderDraft): ProjectFolder {
  assertFolderExists(dependencies, draft.parentId);
  const folder = buildFolder(draft, { id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  dependencies.folders.insert(folder);
  return folder;
}

export function updateFolder(
  dependencies: Pick<FolderDependencies, 'folders'>,
  folderId: string,
  { name, parentId }: FolderChanges,
): ProjectFolder {
  if (parentId !== undefined) {
    assertFolderExists(dependencies, parentId);
    assertFolderMove(dependencies.folders.fetchAll(), folderId, parentId);
  }
  return dependencies.folders.update(folderId, {
    ...(name !== undefined && { name: buildFolderName(name) }),
    ...(parentId !== undefined && { parentId }),
  });
}

export async function deleteFolder(dependencies: FolderDependencies, folderId: string): Promise<FolderDeletion | null> {
  const folder = dependencies.folders.fetch(folderId);
  const folderIds = listFolderIdsDeepestFirst(dependencies.folders.fetchAll(), folderId);
  const projectsInside = await fetchProjectsInside(dependencies, folderIds);
  const isConfirmed = await dependencies.confirmation.confirm(
    buildDeletionConfirmation(dependencies.settings.fetchAppLanguage(), { folder, subfolderCount: folderIds.length - 1, projectsInside }),
  );
  if (!isConfirmed) return null;

  const failures = await deleteProjectsInside(dependencies, projectsInside);
  for (const id of folderIds) if (isEmptyFolder(dependencies, id)) dependencies.folders.remove(id);
  return { projects: dependencies.projects.fetchAll(), folders: dependencies.folders.fetchAll(), failures };
}

export function assertFolderExists({ folders }: Pick<FolderDependencies, 'folders'>, folderId: string | null | undefined): void {
  if (folderId && !folders.has(folderId)) throw new Error(`No folder with id ${folderId}.`);
}

async function fetchProjectsInside(dependencies: FolderDependencies, folderIds: string[]): Promise<ProjectInside[]> {
  const allProjects = dependencies.projects.fetchAll();
  const projects = folderIds.flatMap((folderId) => allProjects.filter((project) => project.folderId === folderId));
  return Promise.all(
    projects.map(async (project) => ({
      project,
      name: nameProject(project, projects),
      uncommittedCount: await countUncommittedFiles(dependencies, project),
    })),
  );
}

function nameProject(project: Project, projects: Project[]): string {
  const isTitleShared = projects.some((other) => other.id !== project.id && other.issue.title === project.issue.title);
  return isTitleShared ? `${project.issue.title} · ${project.branch}` : project.issue.title;
}

async function countUncommittedFiles({ worktrees }: FolderDependencies, project: Project): Promise<number> {
  try {
    return (await worktrees.fetchUncommittedFiles(project.worktreePath)).length;
  } catch {
    return 0;
  }
}

function buildDeletionConfirmation(
  language: Language,
  { folder, subfolderCount, projectsInside }: { folder: ProjectFolder; subfolderCount: number; projectsInside: ProjectInside[] },
): ConfirmationRequest {
  if (subfolderCount === 0 && projectsInside.length === 0) {
    return { message: text('projects.deleteFolder.confirm', { name: folder.name }), confirmLabel: text('projects.deleteFolder.delete') };
  }
  const uncommittedProjects = projectsInside.filter(({ uncommittedCount }) => uncommittedCount > 0);
  return {
    message: text('projects.deleteFolder.confirmWithContent', { name: folder.name }),
    details: [
      ...(projectsInside.length > 0 ? [describeProjectCount(projectsInside.length)] : []),
      ...(subfolderCount > 0 ? [describeSubfolderCount(subfolderCount, { hasProjects: projectsInside.length > 0 })] : []),
      ...(uncommittedProjects.length > 0
        ? [
            uncommittedProjects.length === 1
              ? text('projects.deleteFolder.uncommittedProject')
              : text('projects.deleteFolder.uncommittedProjects'),
            text('projects.deleteFolder.uncommittedList', { projects: listUncommittedProjects(language, uncommittedProjects).join('\n') }),
          ]
        : []),
    ],
    confirmLabel: uncommittedProjects.length > 0 ? text('projects.deleteFolder.deleteAndLose') : text('projects.deleteFolder.delete'),
  };
}

function describeProjectCount(count: number) {
  return count === 1 ? text('projects.deleteFolder.deletesProject') : text('projects.deleteFolder.deletesProjects', { count });
}

function describeSubfolderCount(count: number, { hasProjects }: { hasProjects: boolean }) {
  if (!hasProjects)
    return count === 1 ? text('projects.deleteFolder.deletesSubfolder') : text('projects.deleteFolder.deletesSubfolders', { count });
  return count === 1 ? text('projects.deleteFolder.alsoDeletesSubfolder') : text('projects.deleteFolder.alsoDeletesSubfolders', { count });
}

function listUncommittedProjects(language: Language, uncommittedProjects: ProjectInside[]): string[] {
  const lines = uncommittedProjects
    .slice(0, MAX_LISTED_PROJECTS)
    .map((projectInside) => describeUncommittedProject(language, projectInside));
  const otherCount = uncommittedProjects.length - MAX_LISTED_PROJECTS;
  if (otherCount <= 0) return lines;
  const otherLine =
    otherCount === 1 ? text('projects.deleteFolder.oneMoreProject') : text('projects.deleteFolder.moreProjects', { count: otherCount });
  return [...lines, translate(language, otherLine.key, otherLine.params)];
}

function describeUncommittedProject(language: Language, { name, uncommittedCount }: ProjectInside): string {
  const line =
    uncommittedCount === 1
      ? text('projects.deleteFolder.projectChange', { title: name })
      : text('projects.deleteFolder.projectChanges', { title: name, count: uncommittedCount });
  return translate(language, line.key, line.params);
}

async function deleteProjectsInside(dependencies: FolderDependencies, projectsInside: ProjectInside[]): Promise<ProjectDeletionFailure[]> {
  if (projectsInside.length === 0) return [];
  const projectIds = projectsInside.map(({ project }) => project.id);
  await Promise.all([stopProjectTerminals(dependencies, projectIds), stopTasksOnProjectDeletion(dependencies, projectIds)]);
  const failures: ProjectDeletionFailure[] = [];
  for (const { project, name, uncommittedCount } of projectsInside) {
    const isForced = uncommittedCount > 0;
    try {
      await deleteStoppedProject(dependencies, project, { isForced });
    } catch (error) {
      failures.push({
        projectId: project.id,
        name,
        explanation: await explainDeletionFailure(dependencies, project, { isForced }),
        error: decodeErrorMessage(encodeErrorMessage(error)),
      });
    }
  }
  return failures;
}

async function explainDeletionFailure(
  dependencies: FolderDependencies,
  project: Project,
  { isForced }: { isForced: boolean },
): Promise<TranslatableText | null> {
  const lock = await dependencies.worktrees
    .fetchWorktreeLock({ repoPath: dependencies.settings.fetch().repoPath, worktreePath: project.worktreePath })
    .catch(() => null);
  if (lock) {
    const folder = project.worktreePath;
    return lock.reason
      ? text('projects.deleteFolder.lockedWithReason', {
          reason: lock.reason,
          folder,
        })
      : text('projects.deleteFolder.locked', { folder });
  }
  if (!isForced && (await countUncommittedFiles(dependencies, project)) > 0) {
    return text('projects.deleteFolder.changedAfterConfirm');
  }
  return null;
}

function isEmptyFolder({ folders, projects }: FolderDependencies, folderId: string): boolean {
  return (
    !folders.fetchAll().some((folder) => folder.parentId === folderId) &&
    !projects.fetchAll().some((project) => project.folderId === folderId)
  );
}
