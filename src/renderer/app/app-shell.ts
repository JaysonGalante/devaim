import logoUrl from '#renderer/assets/logo.svg';
import {
  openFolderDeletionErrorDialog,
  openFolderNameDialog,
  openMoveDialog,
  openUndeletedProjectsDialog,
} from '#renderer/projects/folder-dialogs.ts';
import { openMoveProjectDialog } from '#renderer/projects/move-project-dialog.ts';
import { openNewProjectDialog } from '#renderer/projects/new-project-dialog.ts';
import { type ProjectWorkspace, createProjectWorkspace } from '#renderer/projects/project-workspace.ts';
import { createScheduledTasksView } from '#renderer/scheduling/scheduled-tasks-view.ts';
import { createSettingsView } from '#renderer/settings/settings-view.ts';
import { devaim } from '#renderer/shared/api.ts';
import { startDevaimFileFeed } from '#renderer/shared/devaim-file-feed.ts';
import { buildButton, h } from '#renderer/shared/dom.ts';
import { readStoredValue, storeValue } from '#renderer/shared/local-preferences.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import type { AppState, Project, ProjectFolder } from '#shared/contract';
import { collectDescendantIds } from '#shared/folder-tree.ts';
import { joinTexts, text } from '#shared/i18n/text.ts';
import { createHelpView } from './help-view.ts';
import { createNotificationCenter } from './notification-center.ts';
import { type Selection, type SidebarItem, VIEW_SELECTIONS, createProjectSidebar } from './project-sidebar.ts';

const SELECTION_KEY = 'selection';

export async function startApp(root: HTMLElement): Promise<void> {
  const appState: AppState = await devaim.loadApp();
  const workspaces = new Map<string, ProjectWorkspace>();
  const views = {
    tasks: createScheduledTasksView({ getProjects: () => appState.projects }),
    settings: createSettingsView({
      projectTypes: appState.projectTypes,
      getSettings: () => appState.settings,
      onSettingsChange: (settings) => (appState.settings = settings),
    }),
    help: createHelpView(),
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
  const notificationCenter = createNotificationCenter({
    canOpen: ({ target }) => target.kind !== 'project' || appState.projects.some((project) => project.id === target.projectId),
    onOpen: ({ target }) => {
      if (target.kind === 'scheduled-tasks') select('tasks');
      else if (target.kind === 'settings') select('settings', target.sectionId);
      else if (appState.projects.some((project) => project.id === target.projectId)) select(target.projectId);
    },
  });
  const sidebar = createProjectSidebar({
    projectTypes: appState.projectTypes,
    headerActions: [notificationCenter.element],
    actions: { select, createProject: createNewProject, createFolder, renameFolder, deleteFolder, moveItem, chooseDestination },
  });
  let selection: Selection = null;
  const deletingFolderIds = new Set<string>();
  const deletedProjectIds = new Set<string>();

  root.append(sidebar.element, workspaceHost);
  startDevaimFileFeed();
  fetchModels().catch(() => {});
  devaim.onProjectUpdated(handleProjectUpdated);
  devaim.onSettingsUpdated((settings) => (appState.settings = settings));
  select(findInitialSelection());

  function findInitialSelection(): Selection {
    const stored = readStoredValue(SELECTION_KEY);
    if (stored && (VIEW_SELECTIONS.includes(stored) || appState.projects.some((project) => project.id === stored))) return stored;
    return appState.projects[0]?.id ?? null;
  }

  function select(nextSelection: Selection, sectionId?: string): void {
    selection = nextSelection;
    storeValue(SELECTION_KEY, selection);
    renderSidebar();
    welcome.hidden = selection !== null;
    for (const [name, view] of Object.entries(views)) {
      if (name === selection) view.show(sectionId);
      else view.hide();
    }
    for (const [projectId, workspace] of workspaces) if (projectId !== selection) workspace.hide();
    if (selection && !VIEW_SELECTIONS.includes(selection)) findOrCreateWorkspace(selection)?.show();
  }

  function renderSidebar(): void {
    sidebar.render({ projects: appState.projects, folders: appState.folders, selection, deletingFolderIds: [...deletingFolderIds] });
  }

  function findOrCreateWorkspace(projectId: string): ProjectWorkspace | null {
    const existingWorkspace = workspaces.get(projectId);
    if (existingWorkspace) return existingWorkspace;
    const project = appState.projects.find((candidate) => candidate.id === projectId);
    if (!project) return null;
    const workspace = createProjectWorkspace(project, {
      projectTypes: appState.projectTypes,
      onMove: moveProject,
      onDelete: deleteProject,
    });
    workspaceHost.append(workspace.element);
    workspaces.set(projectId, workspace);
    return workspace;
  }

  function handleProjectUpdated(project: Project): void {
    replaceProject(project);
    renderSidebar();
  }

  function replaceProject(project: Project): void {
    if (deletedProjectIds.has(project.id)) return;
    if (appState.projects.some((candidate) => candidate.id === project.id)) {
      appState.projects = appState.projects.map((candidate) => (candidate.id === project.id ? project : candidate));
    } else {
      appState.projects = [project, ...appState.projects];
    }
    workspaces.get(project.id)?.update(project);
  }

  function replaceFolder(folder: ProjectFolder): void {
    appState.folders = appState.folders.map((candidate) => (candidate.id === folder.id ? folder : candidate));
  }

  async function createNewProject(folderId: string | null): Promise<void> {
    const project = await openNewProjectDialog({
      projectTypes: appState.projectTypes,
      settings: appState.settings,
      folders: appState.folders,
      folderId,
      onOpenRepositories: () => {
        select('settings', 'repository');
        views.settings.element.querySelector<HTMLElement>('.settings-nav-item.is-selected')?.focus();
      },
    });
    if (!project) return;
    if (!appState.projects.some((candidate) => candidate.id === project.id)) appState.projects = [project, ...appState.projects];
    sidebar.revealFolder(project.folderId);
    select(project.id);
  }

  async function moveProject(projectId: string): Promise<void> {
    const project = appState.projects.find((candidate) => candidate.id === projectId);
    if (!project) return;
    const result = await openMoveProjectDialog({ project, settings: appState.settings });
    if (!result) return;
    await closeWorkspace(projectId);
    appState.projects = appState.projects.map((candidate) => (candidate.id === projectId ? result.project : candidate));
    select(projectId);
    const notices = [result.cleanup.reason, ...(result.keptExtraReasons ?? [])].filter((notice) => notice !== null && notice !== undefined);
    if (notices.length > 0) workspaces.get(projectId)?.showNotice(joinTexts(notices, ' '));
  }

  async function deleteProject(projectId: string): Promise<void> {
    if (!(await devaim.deleteProject(projectId))) return;
    deletedProjectIds.add(projectId);
    await closeWorkspace(projectId);
    appState.projects = appState.projects.filter((project) => project.id !== projectId);
    select(appState.projects[0]?.id ?? null);
  }

  async function closeWorkspace(projectId: string): Promise<void> {
    await workspaces.get(projectId)?.dispose();
    workspaces.delete(projectId);
  }

  async function createFolder(parentId: string | null): Promise<void> {
    const folder = await openFolderNameDialog({
      title: parentId ? text('projects.folders.newSubfolder') : text('projects.folders.newFolder'),
      confirmLabel: text('projects.folders.createFolder'),
      save: (name) => devaim.createFolder({ name, parentId }),
    });
    if (!folder) return;
    appState.folders = [...appState.folders, folder];
    sidebar.revealFolder(parentId);
    renderSidebar();
  }

  async function renameFolder(folder: ProjectFolder): Promise<void> {
    const renamedFolder = await openFolderNameDialog({
      title: text('projects.folders.renameFolder'),
      confirmLabel: text('projects.folders.rename'),
      initialName: folder.name,
      save: (name) => devaim.updateFolder(folder.id, { name }),
    });
    if (!renamedFolder) return;
    replaceFolder(renamedFolder);
    renderSidebar();
  }

  async function deleteFolder(folder: ProjectFolder): Promise<void> {
    markFolderDeleting(folder.id, true);
    const result = await devaim.deleteFolder(folder.id).then(
      (deletion) => ({ deletion }),
      (error: unknown) => ({ error }),
    );
    markFolderDeleting(folder.id, false);
    if ('error' in result) {
      await openFolderDeletionErrorDialog(result.error);
      return;
    }
    const { deletion } = result;
    if (!deletion) return;
    const remainingIds = new Set(deletion.projects.map((project) => project.id));
    const deletedIds = appState.projects.map((project) => project.id).filter((projectId) => !remainingIds.has(projectId));
    for (const deletedId of deletedIds) deletedProjectIds.add(deletedId);
    await Promise.all(deletedIds.map(closeWorkspace));
    appState.projects = deletion.projects;
    appState.folders = deletion.folders;
    if (selection && deletedIds.includes(selection)) select(appState.projects[0]?.id ?? null);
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
    if (item.kind === 'project') replaceProject(await devaim.updateProject(item.id, { folderId }));
    else replaceFolder(await devaim.updateFolder(item.id, { parentId: folderId }));
    sidebar.revealFolder(folderId);
    renderSidebar();
  }

  async function chooseDestination(item: SidebarItem): Promise<void> {
    const isFolder = item.kind === 'folder';
    await openMoveDialog({
      title: isFolder ? text('projects.folders.moveFolder') : text('projects.folders.moveProject'),
      folders: appState.folders,
      currentFolderId: isFolder
        ? (appState.folders.find((folder) => folder.id === item.id)?.parentId ?? null)
        : (appState.projects.find((project) => project.id === item.id)?.folderId ?? null),
      excludedIds: isFolder ? [item.id, ...collectDescendantIds(appState.folders, item.id)] : [],
      move: (folderId) => moveItem(item, folderId),
    });
  }
}
