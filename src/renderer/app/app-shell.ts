import logoUrl from '#renderer/assets/logo.svg';
import { HelpView } from '#renderer/help/index.ts';
import { NotificationCenterView } from '#renderer/notifications/index.ts';
import {
  openFolderDeletionErrorDialog,
  openFolderNameDialog,
  openMoveDialog,
  openUndeletedProjectsDialog,
} from '#renderer/projects/folder-dialogs.ts';
import { openMoveProjectDialog } from '#renderer/projects/move-project-dialog.ts';
import { openNewProjectDialog } from '#renderer/projects/new-project-dialog.ts';
import { type ProjectWorkspace, createProjectWorkspace } from '#renderer/projects/project-workspace.ts';
import * as projectData from '#renderer/projects/index.ts';
import { createScheduledTasksView } from '#renderer/scheduling/scheduled-tasks-view.ts';
import { settingsQuery } from '#renderer/settings/index.ts';
import { startDevaimFileFeed } from '#renderer/shared/devaim-file-feed.ts';
import { buildButton, h } from '#renderer/shared/dom.ts';
import { createIslandView } from '#renderer/shared/island-view.ts';
import { readStoredValue, storeValue } from '#renderer/shared/local-preferences.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import { mountIsland, windowData } from '#renderer/shared/window-data.ts';
import type { NotificationTarget, Project, ProjectFolder, Settings } from '#shared/contract';
import { collectDescendantIds } from '#shared/folder-tree.ts';
import { joinTexts, text } from '#shared/i18n/text.ts';
import { SettingsView } from './index.ts';
import type { ViewShow } from './islands.ts';
import { type Selection, type SidebarItem, VIEW_SELECTIONS, createProjectSidebar } from './project-sidebar.ts';

const SELECTION_KEY = 'selection';

export async function startApp(root: HTMLElement): Promise<void> {
  const data = windowData();
  const { queryClient } = data;
  const { projectTypes } = await projectData.loadApp(data);
  const getProjects = (): Project[] => queryClient.getQueryData(projectData.projectsQuery(data.projects).queryKey) ?? [];
  const getFolders = (): ProjectFolder[] => queryClient.getQueryData(projectData.foldersQuery(data.projects).queryKey) ?? [];
  const getSettings = (): Settings => queryClient.getQueryData(settingsQuery(data.settings).queryKey)!;
  const workspaces = new Map<string, ProjectWorkspace>();
  const views = {
    tasks: createScheduledTasksView({ getProjects }),
    settings: createIslandView(SettingsView, {
      storageKey: 'settingsSection',
      props: (state) => ({ ...state, onModelsChange: listModelsAgain }),
    }),
    help: createIslandView(HelpView, {
      storageKey: 'helpPage',
      props: ({ section, 'onUpdate:section': onUpdateSection }) => ({ section, 'onUpdate:section': onUpdateSection }),
    }),
  };
  const welcome = h(
    'section',
    { class: 'welcome', 'aria-labelledby': 'welcome-title' },
    h('img', { class: 'welcome-logo', src: logoUrl, alt: '' }),
    h('h1', { id: 'welcome-title' }, 'devaim'),
    h('p', { class: 'welcome-tagline' }, text('app.shell.tagline')),
    h('p', { class: 'muted' }, text('app.shell.intro')),
    buildButton(text('common.newProject'), () => createNewProject(null), { variant: 'primary', size: 'regular' }),
  );
  const workspaceHost = h(
    'main',
    { class: 'workspace-host' },
    welcome,
    Object.values(views).map((view) => view.element),
  );
  const notificationHost = h('div', { class: 'island-view' });
  mountIsland(notificationHost, NotificationCenterView, { onOpen: openNotificationTarget });
  const sidebar = createProjectSidebar({
    projectTypes,
    headerActions: [notificationHost],
    actions: { select, createProject: createNewProject, createFolder, renameFolder, deleteFolder, moveItem, chooseDestination },
  });
  let selection: Selection = null;
  const deletingFolderIds = new Set<string>();

  root.append(sidebar.element, workspaceHost);
  startDevaimFileFeed();
  fetchModels().catch(() => {});
  data.projects.onProjectUpdated(handleProjectUpdated);
  select(findInitialSelection());

  function findInitialSelection(): Selection {
    const stored = readStoredValue(SELECTION_KEY);
    if (stored && (VIEW_SELECTIONS.includes(stored) || getProjects().some((project) => project.id === stored))) return stored;
    return getProjects()[0]?.id ?? null;
  }

  function select(nextSelection: Selection, sectionId?: string, options?: ViewShow): void {
    selection = nextSelection;
    storeValue(SELECTION_KEY, selection);
    renderSidebar();
    welcome.hidden = selection !== null;
    for (const [name, view] of Object.entries(views)) {
      if (name === selection) view.show(sectionId, options);
      else view.hide();
    }
    for (const [projectId, workspace] of workspaces) if (projectId !== selection) workspace.hide();
    if (selection && !VIEW_SELECTIONS.includes(selection)) findOrCreateWorkspace(selection)?.show();
  }

  // The project of a notification of the system may be deleted since: nothing opens then.
  function openNotificationTarget(target: NotificationTarget): void {
    if (target.kind === 'scheduled-tasks') select('tasks');
    else if (target.kind === 'settings') select('settings', target.sectionId);
    else if (getProjects().some((project) => project.id === target.projectId)) select(target.projectId);
  }

  function renderSidebar(): void {
    sidebar.render({ projects: getProjects(), folders: getFolders(), selection, deletingFolderIds: [...deletingFolderIds] });
  }

  function findOrCreateWorkspace(projectId: string): ProjectWorkspace | null {
    const existingWorkspace = workspaces.get(projectId);
    if (existingWorkspace) return existingWorkspace;
    const project = getProjects().find((candidate) => candidate.id === projectId);
    if (!project) return null;
    const workspace = createProjectWorkspace(project, {
      projectTypes,
      onMove: moveProject,
      onDelete: deleteProject,
    });
    workspaceHost.append(workspace.element);
    workspaces.set(projectId, workspace);
    return workspace;
  }

  // The cache already holds the project: connectProjects wrote it before this listener runs.
  function handleProjectUpdated(project: Project): void {
    updateWorkspace(project);
    renderSidebar();
  }

  function updateWorkspace(project: Project): void {
    if (!projectData.wasProjectDeleted(queryClient, project.id)) workspaces.get(project.id)?.update(project);
  }

  async function createNewProject(folderId: string | null): Promise<void> {
    const project = await openNewProjectDialog({
      projectTypes,
      settings: getSettings(),
      folders: getFolders(),
      folderId,
      onOpenRepositories: () => {
        select('settings', 'repository', { isNavigationFocused: true });
      },
    });
    if (!project) return;
    sidebar.revealFolder(project.folderId);
    select(project.id);
  }

  async function moveProject(projectId: string): Promise<void> {
    const project = getProjects().find((candidate) => candidate.id === projectId);
    if (!project) return;
    const result = await openMoveProjectDialog({ project, settings: getSettings() });
    if (!result) return;
    await closeWorkspace(projectId);
    select(projectId);
    const notices = [result.cleanup.reason, ...(result.keptExtraReasons ?? [])].filter((notice) => notice !== null && notice !== undefined);
    if (notices.length > 0) workspaces.get(projectId)?.showNotice(joinTexts(notices, ' '));
  }

  async function deleteProject(projectId: string): Promise<void> {
    if (!(await projectData.deleteProject(data, projectId))) return;
    await closeWorkspace(projectId);
    select(getProjects()[0]?.id ?? null);
  }

  async function closeWorkspace(projectId: string): Promise<void> {
    await workspaces.get(projectId)?.dispose();
    workspaces.delete(projectId);
  }

  async function createFolder(parentId: string | null): Promise<void> {
    const folder = await openFolderNameDialog({
      title: parentId ? text('projects.folders.newSubfolder') : text('projects.folders.newFolder'),
      confirmLabel: text('projects.folders.createFolder'),
      save: (name) => projectData.createFolder(data, { name, parentId }),
    });
    if (!folder) return;
    sidebar.revealFolder(parentId);
    renderSidebar();
  }

  async function renameFolder(folder: ProjectFolder): Promise<void> {
    const renamedFolder = await openFolderNameDialog({
      title: text('projects.folders.renameFolder'),
      confirmLabel: text('projects.folders.rename'),
      initialName: folder.name,
      save: (name) => projectData.updateFolder(data, folder.id, { name }),
    });
    if (!renamedFolder) return;
    renderSidebar();
  }

  async function deleteFolder(folder: ProjectFolder): Promise<void> {
    markFolderDeleting(folder.id, true);
    const result = await projectData.deleteFolder(data, folder.id).catch((error: unknown) => ({ error }));
    markFolderDeleting(folder.id, false);
    if ('error' in result) {
      await openFolderDeletionErrorDialog(result.error);
      return;
    }
    const { deletion, removedProjectIds } = result;
    if (!deletion) return;
    await Promise.all(removedProjectIds.map(closeWorkspace));
    if (selection && removedProjectIds.includes(selection)) select(getProjects()[0]?.id ?? null);
    else renderSidebar();
    if (deletion.failures.length === 0) return;
    sidebar.focusFolder(folder.id);
    await openUndeletedProjectsDialog(deletion.failures);
  }

  function markFolderDeleting(folderId: string, isDeleting: boolean): void {
    if (isDeleting) deletingFolderIds.add(folderId);
    else deletingFolderIds.delete(folderId);
    renderSidebar();
  }

  async function moveItem(item: SidebarItem, folderId: string | null): Promise<void> {
    if (item.kind === 'project') updateWorkspace(await projectData.updateProject(data, item.id, { folderId }));
    else await projectData.updateFolder(data, item.id, { parentId: folderId });
    sidebar.revealFolder(folderId);
    renderSidebar();
  }

  async function chooseDestination(item: SidebarItem): Promise<void> {
    const isFolder = item.kind === 'folder';
    await openMoveDialog({
      title: isFolder ? text('projects.folders.moveFolder') : text('projects.folders.moveProject'),
      folders: getFolders(),
      currentFolderId: isFolder
        ? (getFolders().find((folder) => folder.id === item.id)?.parentId ?? null)
        : (getProjects().find((project) => project.id === item.id)?.folderId ?? null),
      excludedIds: isFolder ? [item.id, ...collectDescendantIds(getFolders(), item.id)] : [],
      move: (folderId) => moveItem(item, folderId),
    });
  }
}

// Settings tells that the models may have changed: the screens of the old window that list them apart from the cache,
// the model pickers of the new-project dialog, the workspace and the task dialog, and the scheduled tasks, which warn
// when the model of a task is turned off or missing, list them again, until they move to Vue.
function listModelsAgain(): void {
  fetchModels({ refresh: true }).catch(() => {});
}
