import { type BugDashboardPanel, createBugDashboard } from '#renderer/bug/bug-dashboard.ts';
import { createDriDashboard } from '#renderer/dri/dri-dashboard.ts';
import { createMockupsPanel } from '#renderer/dri/mockups-panel.ts';
import { createReviewPanel } from '#renderer/feature/review-panel.ts';
import { GitTreeView } from '#renderer/git/index.ts';
import { updateProject } from '#renderer/projects/index.ts';
import { buildButton, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError, formatIssueReference } from '#renderer/shared/format.ts';
import { createIslandPanel } from '#renderer/shared/island-panel.ts';
import { createMarkdownEditor, createMarkdownFilePanel } from '#renderer/shared/markdown-panels.ts';
import { loadModelsInto } from '#renderer/shared/model-catalog.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { createSplitPanes } from '#renderer/shared/split-panes.ts';
import { type Tab, createTabGroup } from '#renderer/shared/tab-group.ts';
import { createTerminalPanel } from '#renderer/shared/terminal-panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { Project, ProjectChanges, ProjectTypeLabels } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { type ChangesPanel, createChangesPanel } from './changes-panel.ts';

export interface ProjectWorkspace {
  element: HTMLElement;
  show(): void;
  hide(): void;
  update(project: Project): void;
  showNotice(message: Text | string): void;
  dispose(): Promise<void>;
}

export function createProjectWorkspace(
  initialProject: Project,
  {
    projectTypes,
    onMove,
    onDelete,
  }: { projectTypes: ProjectTypeLabels; onMove(projectId: string): void; onDelete(projectId: string): Promise<void> },
): ProjectWorkspace {
  const data = windowData();
  let project = initialProject;
  const hasIssue = project.issue.source !== 'none';
  let isStarted = false;
  let isAgentStartPending = false;
  const agentPanel = createTerminalPanel({ projectId: project.id, kind: 'agent' });
  const setupPanel = createTerminalPanel({ projectId: project.id, kind: 'setup' });
  const shellPanel = createTerminalPanel({ projectId: project.id, kind: 'shell' });
  let bugDashboardPanel: BugDashboardPanel | null = null;
  let changesPanel: ChangesPanel | null = null;
  // The tabs moved to Vue, which close with the workspace: they would go on reading a project that is gone. The old ones
  // stay in memory until they move, as they always have. The editor of the investigation saves as it closes, even over a
  // version of the agent that waits for the choice of the user.
  const islandPanels: Panel[] = [];
  const agentWaitingNote = h('p', { class: 'empty-state' }, text('projects.workspace.waitingForSetup'));
  const restartBanner = h(
    'div',
    { class: 'banner', role: 'status', hidden: true },
    h('span', {}, text('projects.workspace.restartHint')),
    buildButton(text('projects.workspace.restartAgent'), restartAgent, { variant: 'primary' }),
  );
  const setupFailedBanner = h(
    'div',
    { class: 'banner banner-danger', role: 'alert', hidden: true },
    h('span', {}, text('projects.workspace.setupFailed')),
    buildButton(text('projects.workspace.retrySetup'), retrySetup),
    buildButton(text('projects.workspace.startAnyway'), () => changeProject({ status: 'ready' }, { isAgentSetting: false }), {
      variant: 'quiet',
    }),
  );
  const noticeBanner = h('div', { class: 'banner', role: 'status', hidden: true });
  const errorBanner = h('div', { class: 'banner banner-danger', role: 'alert', hidden: true });
  const modelPicker = createModelPicker({
    model: project.model,
    variant: project.variant,
    onChange: (selection) => changeProject(selection, { isAgentSetting: true }),
  });
  const autoModeSwitch = h('input', {
    id: `auto-mode-${project.id}`,
    class: 'switch',
    type: 'checkbox',
    role: 'switch',
    checked: Boolean(project.isAutoMode),
    onChange: () => changeProject({ isAutoMode: autoModeSwitch.checked }, { isAgentSetting: true }),
  });
  const documentTabs = createTabGroup(buildDocumentTabs(), {
    label: text('projects.workspace.documents'),
    idPrefix: `documents-${project.id}`,
  });
  const terminalTabs = createTabGroup(buildTerminalTabs(), {
    label: text('projects.workspace.terminals'),
    idPrefix: `terminals-${project.id}`,
    initialTabId: project.status === 'ready' ? 'agent' : 'setup',
  });
  const titleId = `workspace-title-${project.id}`;
  const titleElement = h('h1', { id: titleId, class: 'workspace-title' }, project.issue.title);
  const element = h(
    'section',
    { class: 'project-workspace', 'aria-labelledby': titleId, hidden: true },
    buildHeader(),
    restartBanner,
    setupFailedBanner,
    noticeBanner,
    errorBanner,
    createSplitPanes(documentTabs.element, terminalTabs.element, { storageKey: 'workspaceSplit' }),
  );
  loadModelsInto(modelPicker);
  renderStatus();

  return {
    element,
    show() {
      element.hidden = false;
      documentTabs.showActive();
      terminalTabs.showActive();
      if (!isStarted) {
        isStarted = true;
        if (project.status === 'setting-up') setupPanel.start();
        if (project.status === 'ready') startAgent();
      }
      if (isAgentStartPending) startAgent();
    },
    hide() {
      element.hidden = true;
      documentTabs.hideActive();
    },
    update(nextProject) {
      const wasReady = project.status === 'ready';
      const wasWaitingForModel = !agentPanel.isRunning() && (modelPicker.isUnavailable(project) || agentPanel.hasStartFailed());
      project = nextProject;
      setText(titleElement, project.issue.title);
      modelPicker.setValue({ model: project.model, variant: project.variant });
      bugDashboardPanel?.update(project);
      changesPanel?.update(project);
      renderStatus();
      if (isStarted && project.status === 'ready' && (!wasReady || (wasWaitingForModel && !modelPicker.isUnavailable(project)))) {
        startAgent();
      }
    },
    showNotice(message) {
      setChildren(
        noticeBanner,
        h('span', {}, message),
        buildButton(text('common.close'), () => (noticeBanner.hidden = true), { variant: 'quiet' }),
      );
      noticeBanner.hidden = false;
    },
    async dispose() {
      await Promise.all([
        ...islandPanels.map((panel) => panel.dispose?.()),
        agentPanel.dispose(),
        setupPanel.dispose(),
        shellPanel.dispose(),
      ]);
      element.remove();
    },
  };

  function buildHeader(): HTMLElement {
    return h(
      'header',
      { class: 'workspace-header' },
      h(
        'div',
        { class: 'workspace-heading' },
        h(
          'div',
          { class: 'workspace-title-row' },
          h('span', { class: `type-chip type-${project.type}` }, text(projectTypes[project.type].label)),
          titleElement,
        ),
        h(
          'div',
          { class: 'workspace-meta' },
          hasIssue
            ? h(
                'button',
                { class: 'link-button', type: 'button', onClick: () => data.desktop.openExternal(project.issue.url) },
                formatIssueReference(project.issue),
                ' ↗',
              )
            : h('span', {}, formatIssueReference(project.issue)),
          h('span', { class: 'mono' }, project.branch),
          h(
            'button',
            { class: 'link-button', type: 'button', onClick: () => data.projects.revealProject(project.id) },
            text('projects.workspace.openFolder'),
          ),
        ),
      ),
      h(
        'div',
        { class: 'workspace-actions' },
        modelPicker.element,
        h(
          'label',
          {
            class: 'field-inline',
            for: autoModeSwitch.id,
            title: text('projects.workspace.autoModeHint'),
          },
          h('span', { class: 'field-inline-label' }, text('projects.workspace.autoMode')),
          autoModeSwitch,
        ),
        buildButton(text('projects.moveProject.action'), () => onMove(project.id), { variant: 'quiet', size: 'regular' }),
        buildButton(text('common.delete'), () => runSafely(() => onDelete(project.id)), { variant: 'danger-quiet', size: 'regular' }),
      ),
    );
  }

  function buildDocumentTabs(): Tab[] {
    const issueTab: Tab = {
      id: 'issue',
      label: text('projects.workspace.issue'),
      create: () =>
        createMarkdownFilePanel({
          projectId: project.id,
          fileName: 'issue.md',
          title: text('projects.workspace.issue'),
          emptyText: text('projects.workspace.noIssue'),
          imageRootPath: `${project.worktreePath}/.devaim`,
          actions: [
            buildButton(text('projects.workspace.refreshIssue'), () => runSafely(() => data.projects.refreshIssue(project.id)), {
              variant: 'quiet',
            }),
          ],
        }),
    };
    const changesTab: Tab = {
      id: 'changes',
      label: text('projects.workspace.changes'),
      create: () => (changesPanel = createChangesPanel(project)),
    };
    const gitTreeTab: Tab = {
      id: 'git-tree',
      label: text('projects.workspace.gitTree'),
      create: () => keepIsland(createIslandPanel(GitTreeView, () => ({ projectId: project.id }))),
    };
    const tabsByType: Record<Project['type'], Tab[]> = {
      bug: [
        {
          id: 'dashboard',
          label: text('projects.workspace.dashboard'),
          create: () => (bugDashboardPanel = createBugDashboard(project, { onAgentSettingsChange: showRestartBanner })),
        },
        {
          id: 'investigation',
          label: text('projects.workspace.investigation'),
          create: () =>
            createMarkdownEditor({
              projectId: project.id,
              fileName: 'investigation.md',
              placeholder: text('projects.workspace.editorPlaceholder'),
            }),
        },
        issueTab,
        changesTab,
      ],
      dri: [
        { id: 'dashboard', label: text('projects.workspace.dashboard'), create: () => createDriDashboard(project) },
        { id: 'mockups', label: text('projects.workspace.mockups'), create: () => createMockupsPanel(project) },
        issueTab,
        changesTab,
      ],
      feature: [
        issueTab,
        {
          id: 'decisions',
          label: text('projects.workspace.decisions'),
          create: () =>
            createMarkdownFilePanel({
              projectId: project.id,
              fileName: 'decisions.md',
              title: text('projects.workspace.decisionsTitle'),
              emptyText: text('projects.workspace.noDecisionYet'),
            }),
        },
        gitTreeTab,
        { id: 'review', label: text('projects.workspace.review'), create: () => createReviewPanel(project) },
        changesTab,
      ],
      free: [...(hasIssue ? [issueTab] : []), changesTab, gitTreeTab],
    };
    return tabsByType[project.type];
  }

  function buildTerminalTabs(): Tab[] {
    return [
      {
        id: 'agent',
        label: text('common.agent'),
        create: () => ({ element: h('div', { class: 'agent-tab' }, agentWaitingNote, agentPanel.element), onShow: agentPanel.onShow }),
      },
      {
        id: 'shell',
        label: text('projects.workspace.shell'),
        create: () => ({
          element: shellPanel.element,
          onShow: (options) => {
            shellPanel.onShow(options);
            if (!shellPanel.isRunning()) shellPanel.start();
          },
        }),
      },
      ...(project.status !== 'ready'
        ? [
            {
              id: 'setup',
              label: text('projects.workspace.setup'),
              create: () => ({ element: setupPanel.element, onShow: setupPanel.onShow }),
            },
          ]
        : []),
    ];
  }

  function keepIsland(panel: Panel): Panel {
    islandPanels.push(panel);
    return panel;
  }

  function renderStatus(): void {
    agentWaitingNote.hidden = project.status === 'ready';
    setupFailedBanner.hidden = project.status !== 'setup-failed';
  }

  function startAgent(): void {
    if (element.hidden) {
      isAgentStartPending = true;
      return;
    }
    isAgentStartPending = false;
    if (agentPanel.isRunning()) return;
    terminalTabs.activate('agent');
    agentPanel.start();
  }

  function showRestartBanner(): void {
    if (agentPanel.isRunning()) restartBanner.hidden = false;
  }

  function restartAgent(): void {
    restartBanner.hidden = true;
    terminalTabs.activate('agent');
    agentPanel.restart();
  }

  function retrySetup(): void {
    setupFailedBanner.hidden = true;
    terminalTabs.activate('setup');
    setupPanel.restart();
  }

  async function changeProject(changes: ProjectChanges, { isAgentSetting }: { isAgentSetting: boolean }): Promise<void> {
    await runSafely(async () => {
      const isWaitingForModel = !agentPanel.isRunning() && (modelPicker.isUnavailable(project) || agentPanel.hasStartFailed());
      const updatedProject = await updateProject(data, project.id, changes);
      if (isAgentSetting) {
        project = updatedProject;
        showRestartBanner();
        if (isWaitingForModel && isStarted && project.status === 'ready' && !modelPicker.isUnavailable(project)) startAgent();
      } else {
        const wasReady = project.status === 'ready';
        project = updatedProject;
        renderStatus();
        if (!wasReady && project.status === 'ready') startAgent();
      }
    });
  }

  async function runSafely(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      setChildren(
        errorBanner,
        h('span', {}, formatError(error)),
        buildButton(text('projects.workspace.dismiss'), () => (errorBanner.hidden = true), { variant: 'quiet' }),
      );
      errorBanner.hidden = false;
    }
  }
}
