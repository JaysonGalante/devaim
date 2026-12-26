import logoUrl from '#renderer/assets/logo.svg';
import { HelpView } from '#renderer/help/index.ts';
import { openNewProjectDialog } from '#renderer/projects/new-project-dialog.ts';
import { type ProjectWorkspace, createProjectWorkspace } from '#renderer/projects/project-workspace.ts';
import * as projectData from '#renderer/projects/index.ts';
import { ScheduledTasksView } from '#renderer/scheduling/index.ts';
import { settingsQuery } from '#renderer/settings/index.ts';
import { buildButton, h } from '#renderer/shared/dom.ts';
import { createIslandView } from '#renderer/shared/island-view.ts';
import { readStoredValue, storeValue } from '#renderer/shared/local-preferences.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import { mountIsland, windowData } from '#renderer/shared/window-data.ts';
import { MoveProjectView } from '#renderer/workspaces/index.ts';
import type { MoveProjectResult, NotificationTarget, Project, ProjectFolder, Settings } from '#shared/contract';
import { joinTexts, text } from '#shared/i18n/text.ts';
import { AppSidebar, SettingsView } from './index.ts';
import type { IslandProps, ViewShow } from './islands.ts';
import { type Selection, isView } from './selection.ts';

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
    tasks: createIslandView(ScheduledTasksView, { props: ({ lastShow }) => ({ lastShow }) }),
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
  let selection: Selection = null;
  // The folder of the project created last, which the sidebar unfolds.
  let revealed: { folderId: string | null } | null = null;
  const sidebarHost = h('div', { class: 'island-view' });
  const sidebar = mountIsland(sidebarHost, AppSidebar, describeSidebar());

  root.append(sidebarHost, workspaceHost);
  fetchModels().catch(() => {});
  data.projects.onProjectUpdated(updateWorkspace);
  select(findInitialSelection());

  function findInitialSelection(): Selection {
    const stored = readStoredValue(SELECTION_KEY);
    if (stored && (isView(stored) || getProjects().some((project) => project.id === stored))) return stored;
    return getProjects()[0]?.id ?? null;
  }

  function select(nextSelection: Selection, sectionId?: string, options?: ViewShow): void {
    selection = nextSelection;
    storeValue(SELECTION_KEY, selection);
    sidebar.update(describeSidebar());
    welcome.hidden = selection !== null;
    for (const [name, view] of Object.entries(views)) {
      if (name === selection) view.show(sectionId, options);
      else view.hide();
    }
    for (const [projectId, workspace] of workspaces) if (projectId !== selection) workspace.hide();
    if (selection !== null && !isView(selection)) findOrCreateWorkspace(selection)?.show();
  }

  // The project of a notification of the system may be deleted since: nothing opens then.
  function openNotificationTarget(target: NotificationTarget): void {
    if (target.kind === 'scheduled-tasks') select('tasks');
    else if (target.kind === 'settings') select('settings', target.sectionId);
    else if (getProjects().some((project) => project.id === target.projectId)) select(target.projectId);
  }

  function describeSidebar(): IslandProps<typeof AppSidebar> {
    return {
      selection,
      revealed,
      onSelect: select,
      onCreateProject: createNewProject,
      onProjectsDeleted: closeDeletedProjects,
      onOpenNotification: openNotificationTarget,
    };
  }

  function findOrCreateWorkspace(projectId: string): ProjectWorkspace | null {
    const existingWorkspace = workspaces.get(projectId);
    if (existingWorkspace) return existingWorkspace;
    const project = getProjects().find((candidate) => candidate.id === projectId);
    if (!project) return null;
    const workspace = createProjectWorkspace(project, {
      projectTypes,
      onMove: askToMoveProject,
      onDelete: deleteProject,
    });
    workspaceHost.append(workspace.element);
    workspaces.set(projectId, workspace);
    return workspace;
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
    revealed = { folderId: project.folderId };
    select(project.id);
  }

  function askToMoveProject(projectId: string): void {
    const project = getProjects().find((candidate) => candidate.id === projectId);
    if (!project) return;
    const dialog = mountIsland(h('div'), MoveProjectView, {
      project,
      onClose: () => dialog.unmount(),
      onMoved: (result) => {
        dialog.unmount();
        void reopenMovedProject(projectId, result);
      },
    });
  }

  async function reopenMovedProject(projectId: string, result: MoveProjectResult): Promise<void> {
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

  async function closeDeletedProjects(projectIds: readonly string[]): Promise<void> {
    await Promise.all(projectIds.map(closeWorkspace));
    if (selection !== null && projectIds.includes(selection)) select(getProjects()[0]?.id ?? null);
  }
}

// Settings tells that the models may have changed: the screens of the old window that list them apart from the cache,
// the model pickers of the new-project dialog and the workspace, list them again, until they move to Vue.
function listModelsAgain(): void {
  fetchModels({ refresh: true }).catch(() => {});
}
