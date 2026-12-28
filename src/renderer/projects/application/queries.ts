import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { writeSavedThemes } from '#renderer/code-viewer-themes/index.ts';
import { type SettingsGateway, markSettingsStale, refreshSettings, writeSettings } from '#renderer/settings/index.ts';
import { markMatchingStale, watchData } from '#renderer/shared/cache/index.ts';
import type {
  AppState,
  FolderChanges,
  FolderDeletion,
  FolderDraft,
  MoveProjectDraft,
  MoveProjectResult,
  Project,
  ProjectActivity,
  ProjectChanges,
  ProjectDraft,
  ProjectFolder,
} from '#shared/contract';
import { addProject, listRemovedProjectIds, removeProject, replaceFolder, replaceProject, upsertProject } from '../domain/project-list.ts';
import type { ProjectGateway } from './ports.ts';

export interface ProjectData {
  queryClient: QueryClient;
  projects: ProjectGateway;
}

const PROJECTS_KEY = ['projects', 'list'] as const;
const FOLDERS_KEY = ['projects', 'folders'] as const;
const PROJECT_TYPES_KEY = ['projects', 'types'] as const;
const ACTIVITIES_KEY = ['projects', 'activities'] as const;
const KEPT_KEYS = [PROJECTS_KEY, FOLDERS_KEY, PROJECT_TYPES_KEY, ACTIVITIES_KEY];
// The projects this window deleted, for each cache: an event the main process sent before it deleted one must not
// bring it back. State of the window, not data of the main process, so it stays out of the cache.
const deletedProjectIds = new WeakMap<QueryClient, Set<string>>();

const DEVAIM_FILE_KEY = ['projects', 'devaim-file'] as const;

function buildDevaimFileKey(projectId: string, fileName: string) {
  return [...DEVAIM_FILE_KEY, projectId, fileName] as const;
}

// The projects, the folders and the project types are seeded when the window starts, then kept by projectUpdated
// and by the result of each change: never read again.
export function projectsQuery(projects: ProjectGateway) {
  return queryOptions({ queryKey: PROJECTS_KEY, queryFn: () => projects.listProjects() });
}

export function foldersQuery(projects: ProjectGateway) {
  return queryOptions({ queryKey: FOLDERS_KEY, queryFn: () => projects.listFolders() });
}

export function projectTypesQuery(projects: ProjectGateway) {
  return queryOptions({ queryKey: PROJECT_TYPES_KEY, queryFn: () => projects.fetchProjectTypes() });
}

// What the agents of each project do, by the id of the project: read once, then kept by projectActivityChanged. A project
// created since has none until one of its terminals starts.
export function projectActivitiesQuery(projects: ProjectGateway) {
  return queryOptions({ queryKey: ACTIVITIES_KEY, queryFn: () => projects.fetchProjectActivities() });
}

// A file of the .devaim folder of a project: read again each time it is asked for, and written by devaimFileChanged.
export function devaimFileQuery(projects: ProjectGateway, projectId: string, fileName: string) {
  return queryOptions({ queryKey: buildDevaimFileKey(projectId, fileName), queryFn: () => projects.readDevaimFile(projectId, fileName) });
}

// The project and the file of a key of devaimFileQuery(), or null for any other key: the data of other contexts that
// the main process reads from a file of the .devaim folder watches it.
export function findDevaimFile(queryKey: QueryKey): { projectId: string; fileName: string } | null {
  const [context, kind, projectId, fileName] = queryKey;
  const isDevaimFile = queryKey.length === 4 && context === DEVAIM_FILE_KEY[0] && kind === DEVAIM_FILE_KEY[1];
  return isDevaimFile && typeof projectId === 'string' && typeof fileName === 'string' ? { projectId, fileName } : null;
}

// Marks stale the files of the .devaim folder of a project that a change of another context rewrites, such as the
// Confluence pages a sync copies.
export async function markDevaimFilesStale(
  queryClient: QueryClient,
  projectId: string,
  isChanged: (fileName: string) => boolean,
): Promise<void> {
  await markMatchingStale(queryClient, {
    queryKey: [...DEVAIM_FILE_KEY, projectId],
    predicate: ({ queryKey }) => {
      const file = findDevaimFile(queryKey);
      return file !== null && isChanged(file.fileName);
    },
  });
}

// Writes the projects, what their agents do and the files that the events of the main process carry, until the returned function is called.
export function connectProjects({ queryClient, projects }: ProjectData): () => void {
  for (const key of KEPT_KEYS) queryClient.setQueryDefaults(key, { staleTime: Infinity, gcTime: Infinity });
  const stops = [
    projects.onProjectUpdated((project) => {
      if (!wasProjectDeleted(queryClient, project.id)) changeProjects(queryClient, (list) => upsertProject(list, project));
    }),
    projects.onProjectActivityChanged(({ projectId, activity }) => {
      queryClient.setQueryData<Record<string, ProjectActivity>>(
        ACTIVITIES_KEY,
        (activities) => activities && { ...activities, [projectId]: activity },
      );
    }),
    projects.onDevaimFileChanged(({ projectId, fileName, content }) => {
      queryClient.setQueryData<string | null>(buildDevaimFileKey(projectId, fileName), content);
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

// What this computer keeps for each project, such as the texts not saved yet or the view of its changes.
export interface ProjectStore {
  forgetProject(projectId: string): void;
}

// Has each store forget a project once it leaves the list, even if its tabs never opened. It does so until the returned
// function is called, and marks no data stale.
export function forgetDeletedProjects({ queryClient, projects }: ProjectData, stores: readonly ProjectStore[]): () => void {
  return watchData(queryClient, projectsQuery(projects).queryKey, (previous, next) => {
    for (const projectId of listRemovedProjectIds(previous, next)) {
      for (const store of stores) store.forgetProject(projectId);
    }
    return [];
  });
}

export async function loadApp({ queryClient, projects }: ProjectData): Promise<AppState> {
  const state = await projects.loadApp();
  writeSettings(queryClient, state.settings);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, state.projects);
  queryClient.setQueryData<ProjectFolder[]>(FOLDERS_KEY, state.folders);
  queryClient.setQueryData(PROJECT_TYPES_KEY, state.projectTypes);
  writeSavedThemes(queryClient, state.savedCodeViewerThemes);
  return state;
}

export function wasProjectDeleted(queryClient: QueryClient, projectId: string): boolean {
  return deletedProjectIds.get(queryClient)?.has(projectId) ?? false;
}

// The model and the effort of a new project become the default ones: the window reads the settings again. The project is
// created even when it cannot read them: they are marked stale instead.
export async function createProject(
  { queryClient, projects, settings }: ProjectData & { settings: SettingsGateway },
  draft: ProjectDraft,
): Promise<Project> {
  const project = await projects.createProject(draft);
  changeProjects(queryClient, (list) => addProject(list, project));
  await refreshSettings({ queryClient, settings }).catch(() => markSettingsStale(queryClient));
  return project;
}

export async function moveProject(
  { queryClient, projects }: ProjectData,
  projectId: string,
  draft: MoveProjectDraft,
): Promise<MoveProjectResult> {
  const result = await projects.moveProject(projectId, draft);
  changeProjects(queryClient, (list) => replaceProject(list, result.project));
  return result;
}

export async function updateProject({ queryClient, projects }: ProjectData, projectId: string, changes: ProjectChanges): Promise<Project> {
  const project = await projects.updateProject(projectId, changes);
  changeProjects(queryClient, (list) => replaceProject(list, project));
  return project;
}

export async function removeTrackedBranch(
  { queryClient, projects }: ProjectData,
  projectId: string,
  worktreePath: string,
): Promise<Project> {
  const project = await projects.removeTrackedBranch(projectId, worktreePath);
  changeProjects(queryClient, (list) => replaceProject(list, project));
  return project;
}

export async function deleteProject({ queryClient, projects }: ProjectData, projectId: string): Promise<boolean> {
  const isDeleted = await projects.deleteProject(projectId);
  if (isDeleted) {
    markProjectsDeleted(queryClient, [projectId]);
    changeProjects(queryClient, (list) => removeProject(list, projectId));
  }
  return isDeleted;
}

export async function createFolder({ queryClient, projects }: ProjectData, draft: FolderDraft): Promise<ProjectFolder> {
  const folder = await projects.createFolder(draft);
  queryClient.setQueryData<ProjectFolder[]>(FOLDERS_KEY, (folders) => folders && [...folders, folder]);
  return folder;
}

export async function updateFolder(
  { queryClient, projects }: ProjectData,
  folderId: string,
  changes: FolderChanges,
): Promise<ProjectFolder> {
  const folder = await projects.updateFolder(folderId, changes);
  queryClient.setQueryData<ProjectFolder[]>(FOLDERS_KEY, (folders) => folders && replaceFolder(folders, folder));
  return folder;
}

// Returns null when the user does not confirm.
export async function deleteFolder({ queryClient, projects }: ProjectData, folderId: string): Promise<FolderDeletion | null> {
  const deletion = await projects.deleteFolder(folderId);
  if (!deletion) return null;
  markProjectsDeleted(queryClient, listRemovedProjectIds(queryClient.getQueryData<Project[]>(PROJECTS_KEY) ?? [], deletion.projects));
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, deletion.projects);
  queryClient.setQueryData<ProjectFolder[]>(FOLDERS_KEY, deletion.folders);
  return deletion;
}

// Each call reaches the main process, even while an earlier read of the same file is still running, and writes what it
// reads. So an editor knows what the file holds right before it saves.
export async function readDevaimFile({ queryClient, projects }: ProjectData, projectId: string, fileName: string): Promise<string | null> {
  const content = await projects.readDevaimFile(projectId, fileName);
  queryClient.setQueryData<string | null>(buildDevaimFileKey(projectId, fileName), content);
  return content;
}

export async function writeDevaimFile(
  { queryClient, projects }: ProjectData,
  projectId: string,
  fileName: string,
  content: string,
): Promise<void> {
  await projects.writeDevaimFile(projectId, fileName, content);
  queryClient.setQueryData<string | null>(buildDevaimFileKey(projectId, fileName), content);
}

function changeProjects(queryClient: QueryClient, change: (projects: Project[]) => Project[]): void {
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, (projects) => projects && change(projects));
}

function markProjectsDeleted(queryClient: QueryClient, projectIds: string[]): void {
  const deletedIds = deletedProjectIds.get(queryClient) ?? new Set<string>();
  for (const projectId of projectIds) deletedIds.add(projectId);
  deletedProjectIds.set(queryClient, deletedIds);
}
