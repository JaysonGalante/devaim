import logoUrl from '#renderer/assets/logo.svg';
import { HelpView } from '#renderer/help/index.ts';
import * as projectData from '#renderer/projects/index.ts';
import { ScheduledTasksView } from '#renderer/scheduling/index.ts';
import { buildButton, h } from '#renderer/shared/dom.ts';
import { type View, createIslandView } from '#renderer/shared/island-view.ts';
import { readStoredValue, storeValue } from '#renderer/shared/local-preferences.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import { mountIsland, windowData } from '#renderer/shared/window-data.ts';
import { NewProjectView, ProjectWorkspaceView } from '#renderer/workspaces/index.ts';
import type { NotificationTarget, Project } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { AppSidebar, SettingsView } from './index.ts';
import type { IslandProps, ViewShow } from './islands.ts';
import { type Selection, isView } from './selection.ts';

const SELECTION_KEY = 'selection';

export async function startApp(root: HTMLElement): Promise<void> {
  const data = windowData();
  const { queryClient } = data;
  await projectData.loadApp(data);
  const getProjects = (): Project[] => queryClient.getQueryData(projectData.projectsQuery(data.projects).queryKey) ?? [];
  const workspaces = new Map<string, View>();
  const views = {
    tasks: createIslandView(ScheduledTasksView, { props: ({ lastShow }) => ({ lastShow }) }),
    settings: createIslandView(SettingsView, {
      storageKey: 'settingsSection',
      props: ({ section, lastShow, 'onUpdate:section': onUpdateSection }) => ({
        section,
        lastShow,
        'onUpdate:section': onUpdateSection,
        onModelsChange: listModelsAgain,
      }),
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
  const sidebarHost = h('div', { class: 'island-view' });
  const sidebar = mountIsland(sidebarHost, AppSidebar, describeSidebar());

  root.append(sidebarHost, workspaceHost);
  fetchModels().catch(() => {});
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
      onSelect: select,
      onCreateProject: createNewProject,
      onProjectsDeleted: closeDeletedProjects,
      onOpenNotification: openNotificationTarget,
    };
  }

  function findOrCreateWorkspace(projectId: string): View | null {
    const existingWorkspace = workspaces.get(projectId);
    if (existingWorkspace) return existingWorkspace;
    if (!getProjects().some((candidate) => candidate.id === projectId)) return null;
    const workspace = createIslandView(ProjectWorkspaceView, {
      props: ({ isShown, lastShow }) => ({ projectId, isShown, lastShow, onDeleted: () => closeDeletedProjects([projectId]) }),
    });
    workspaceHost.append(workspace.element);
    workspaces.set(projectId, workspace);
    return workspace;
  }

  function createNewProject(folderId: string | null): void {
    const dialog = mountIsland(h('div'), NewProjectView, {
      folderId,
      onClosed: (next) => {
        dialog.unmount();
        if (next?.kind === 'project') select(next.projectId);
        else if (next?.kind === 'settings') select('settings', next.sectionId, { isNavigationFocused: true });
      },
    });
  }

  function closeDeletedProjects(projectIds: readonly string[]): void {
    for (const projectId of projectIds) {
      workspaces.get(projectId)?.close();
      workspaces.delete(projectId);
    }
    if (selection !== null && projectIds.includes(selection)) select(getProjects()[0]?.id ?? null);
  }
}

// Settings tells that the models may have changed. OpenCode lists them again, and every screen follows them in the cache.
function listModelsAgain(): void {
  fetchModels({ refresh: true }).catch(() => {});
}
