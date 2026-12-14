import logoUrl from '#renderer/assets/logo.svg';
import { openFolderNameDialog, openMoveDialog } from '#renderer/projects/folder-dialogs.ts';
import { openNewProjectDialog } from '#renderer/projects/new-project-dialog.ts';
import { type ProjectWorkspace, createProjectWorkspace } from '#renderer/projects/project-workspace.ts';
import { createScheduledTasksView } from '#renderer/scheduling/scheduled-tasks-view.ts';
import { createSettingsView } from '#renderer/settings/settings-view.ts';
import { devaim } from '#renderer/shared/api.ts';
import { startDevaimFileFeed } from '#renderer/shared/devaim-file-feed.ts';
import { buildButton, h } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import { readStoredValue, storeValue } from '#renderer/shared/local-preferences.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import type { AppState, Project, ProjectFolder } from '#shared/contract';
import { collectDescendantIds } from '#shared/folder-tree.ts';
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
    { class: 'welcome' },
    h('img', { class: 'welcome-logo', src: logoUrl, alt: '' }),
    h('h1', {}, 'devaim'),
    h('p', { class: 'welcome-tagline' }, t('Every ticket, right on target.')),
    h('p', { class: 'muted' }, t('Turn a GitHub issue or a Trello card into a worktree with its own OpenCode agent.')),
    buildButton(t('New project'), () => createNewProject(null), { variant: 'primary', size: 'regular' }),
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

  root.append(sidebar.element, workspaceHost);
  startDevaimFileFeed();
  fetchModels().catch(() => {});
  devaim.onProjectUpdated(handleProjectUpdated);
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
    sidebar.render({ projects: appState.projects, folders: appState.folders, selection });
  }

  function findOrCreateWorkspace(projectId: string): ProjectWorkspace | null {
    const existingWorkspace = workspaces.get(projectId);
    if (existingWorkspace) return existingWorkspace;
    const project = appState.projects.find((candidate) => candidate.id === projectId);
    if (!project) return null;
    const workspace = createProjectWorkspace(project, { projectTypes: appState.projectTypes, onDelete: deleteProject });
    workspaceHost.append(workspace.element);
    workspaces.set(projectId, workspace);
    return workspace;
  }

  function handleProjectUpdated(project: Project): void {
    replaceProject(project);
    renderSidebar();
  }

  function replaceProject(project: Project): void {
    appState.projects = appState.projects.map((candidate) => (candidate.id === project.id ? project : candidate));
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
    });
    if (!project) return;
    if (!appState.projects.some((candidate) => candidate.id === project.id)) appState.projects = [project, ...appState.projects];
    sidebar.revealFolder(project.folderId);
    select(project.id);
  }

  async function deleteProject(projectId: string): Promise<void> {
    if (!(await devaim.deleteProject(projectId))) return;
    await workspaces.get(projectId)?.dispose();
    workspaces.delete(projectId);
    appState.projects = appState.projects.filter((project) => project.id !== projectId);
    select(appState.projects[0]?.id ?? null);
  }

  async function createFolder(parentId: string | null): Promise<void> {
    const folder = await openFolderNameDialog({
      title: parentId ? t('New subfolder') : t('New folder'),
      confirmLabel: t('Create folder'),
      save: (name) => devaim.createFolder({ name, parentId }),
    });
    if (!folder) return;
    appState.folders = [...appState.folders, folder];
    sidebar.revealFolder(parentId);
    renderSidebar();
  }

  async function renameFolder(folder: ProjectFolder): Promise<void> {
    const renamedFolder = await openFolderNameDialog({
      title: t('Rename folder'),
      confirmLabel: t('Rename'),
      initialName: folder.name,
      save: (name) => devaim.updateFolder(folder.id, { name }),
    });
    if (!renamedFolder) return;
    replaceFolder(renamedFolder);
    renderSidebar();
  }

  async function deleteFolder(folder: ProjectFolder): Promise<void> {
    const projectsAndFolders = await devaim.deleteFolder(folder.id);
    if (!projectsAndFolders) return;
    appState.projects = projectsAndFolders.projects;
    appState.folders = projectsAndFolders.folders;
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
      title: isFolder ? t('Move the folder') : t('Move the project'),
      folders: appState.folders,
      currentFolderId: isFolder
        ? (appState.folders.find((folder) => folder.id === item.id)?.parentId ?? null)
        : (appState.projects.find((project) => project.id === item.id)?.folderId ?? null),
      excludedIds: isFolder ? [item.id, ...collectDescendantIds(appState.folders, item.id)] : [],
      move: (folderId) => moveItem(item, folderId),
    });
  }
}
