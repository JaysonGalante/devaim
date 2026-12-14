import { createBugDashboard } from '#renderer/bug/bug-dashboard.ts';
import { createDriDashboard } from '#renderer/dri/dri-dashboard.ts';
import { createMockupsPanel } from '#renderer/dri/mockups-panel.ts';
import { createGitTreePanel } from '#renderer/feature/git-tree-panel.ts';
import { createReviewPanel } from '#renderer/feature/review-panel.ts';
import { devaim } from '#renderer/shared/api.ts';
import { buildButton, h, setChildren } from '#renderer/shared/dom.ts';
import { formatError, formatIssueReference } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createMarkdownEditor, createMarkdownFilePanel } from '#renderer/shared/markdown-panels.ts';
import { loadModelsInto } from '#renderer/shared/model-catalog.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import { createSplitPanes } from '#renderer/shared/split-panes.ts';
import { type Tab, createTabGroup } from '#renderer/shared/tab-group.ts';
import { createTerminalPanel } from '#renderer/shared/terminal-panel.ts';
import type { Project, ProjectChanges, ProjectTypeLabels } from '#shared/contract';
import { createChangesPanel } from './changes-panel.ts';

export interface ProjectWorkspace {
  element: HTMLElement;
  show(): void;
  hide(): void;
  update(project: Project): void;
  dispose(): Promise<void>;
}

export function createProjectWorkspace(
  initialProject: Project,
  { projectTypes, onDelete }: { projectTypes: ProjectTypeLabels; onDelete(projectId: string): void },
): ProjectWorkspace {
  let project = initialProject;
  const hasIssue = project.issue.source !== 'none';
  let isStarted = false;
  let isAgentStartPending = false;
  const agentPanel = createTerminalPanel({ projectId: project.id, kind: 'agent' });
  const setupPanel = createTerminalPanel({ projectId: project.id, kind: 'setup' });
  const shellPanel = createTerminalPanel({ projectId: project.id, kind: 'shell' });
  const agentWaitingNote = h('p', { class: 'empty-state' }, t('The agent starts when the setup is done.'));
  const restartBanner = h(
    'div',
    { class: 'banner', role: 'status', hidden: true },
    h('span', {}, t('The agent settings changed. Restart the agent to apply them: the conversation continues.')),
    buildButton(t('Restart agent'), restartAgent, { variant: 'primary' }),
  );
  const setupFailedBanner = h(
    'div',
    { class: 'banner banner-danger', role: 'alert', hidden: true },
    h('span', {}, t('The setup failed. Read the Setup tab, then retry.')),
    buildButton(t('Retry setup'), retrySetup),
    buildButton(t('Start the agent anyway'), () => changeProject({ status: 'ready' }, { isAgentSetting: false }), { variant: 'quiet' }),
  );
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
  const documentTabs = createTabGroup(buildDocumentTabs(), { label: t('Documents'), idPrefix: `documents-${project.id}` });
  const terminalTabs = createTabGroup(buildTerminalTabs(), {
    label: t('Terminals'),
    idPrefix: `terminals-${project.id}`,
    initialTabId: project.status === 'ready' ? 'agent' : 'setup',
  });
  const element = h(
    'section',
    { class: 'project-workspace', hidden: true },
    buildHeader(),
    restartBanner,
    setupFailedBanner,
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
    },
    update(nextProject) {
      const wasReady = project.status === 'ready';
      project = nextProject;
      modelPicker.setValue({ model: project.model, variant: project.variant });
      renderStatus();
      if (!wasReady && project.status === 'ready' && isStarted) startAgent();
    },
    async dispose() {
      await Promise.all([agentPanel.dispose(), setupPanel.dispose(), shellPanel.dispose()]);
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
          h('span', { class: `type-chip type-${project.type}` }, t(projectTypes[project.type].label)),
          h('h1', { class: 'workspace-title' }, project.issue.title),
        ),
        h(
          'div',
          { class: 'workspace-meta' },
          hasIssue
            ? h(
                'button',
                { class: 'link-button', type: 'button', onClick: () => devaim.openExternal(project.issue.url) },
                `${formatIssueReference(project.issue)} ↗`,
              )
            : h('span', {}, formatIssueReference(project.issue)),
          h('span', { class: 'mono' }, project.branch),
          h('button', { class: 'link-button', type: 'button', onClick: () => devaim.revealProject(project.id) }, t('Open folder')),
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
            title: t('Approves the agent permissions without asking. The connectors you turned off stay blocked.'),
          },
          h('span', { class: 'field-inline-label' }, t('Auto mode')),
          autoModeSwitch,
        ),
        buildButton(t('Delete'), () => onDelete(project.id), { variant: 'danger-quiet', size: 'regular' }),
      ),
    );
  }

  function buildDocumentTabs(): Tab[] {
    const issueTab: Tab = {
      id: 'issue',
      label: t('Issue'),
      create: () =>
        createMarkdownFilePanel({
          projectId: project.id,
          fileName: 'issue.md',
          title: t('Issue'),
          emptyText: t('The issue was not saved.'),
          actions: [buildButton(t('Refresh from source'), () => runSafely(() => devaim.refreshIssue(project.id)), { variant: 'quiet' })],
        }),
    };
    const changesTab: Tab = { id: 'changes', label: t('Changes'), create: () => createChangesPanel(project) };
    const gitTreeTab: Tab = { id: 'git-tree', label: t('Git tree'), create: () => createGitTreePanel(project) };
    const tabsByType: Record<Project['type'], Tab[]> = {
      bug: [
        { id: 'dashboard', label: t('Dashboard'), create: () => createBugDashboard(project, { onAgentSettingsChange: showRestartBanner }) },
        {
          id: 'investigation',
          label: t('Investigation'),
          create: () =>
            createMarkdownEditor({
              projectId: project.id,
              fileName: 'investigation.md',
              placeholder: t('Write the investigation, or type / for blocks'),
            }),
        },
        issueTab,
        changesTab,
      ],
      dri: [
        { id: 'dashboard', label: t('Dashboard'), create: () => createDriDashboard(project) },
        { id: 'mockups', label: t('Mockups'), create: () => createMockupsPanel(project) },
        issueTab,
        changesTab,
      ],
      feature: [
        issueTab,
        {
          id: 'decisions',
          label: t('Decisions'),
          create: () =>
            createMarkdownFilePanel({
              projectId: project.id,
              fileName: 'decisions.md',
              title: t('Decisions settled with the agent'),
              emptyText: t('No decision yet. The agent grills you on the open points before it plans, and writes each decision here.'),
            }),
        },
        gitTreeTab,
        { id: 'review', label: t('Review'), create: () => createReviewPanel(project) },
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
        label: t('Agent'),
        create: () => ({ element: h('div', { class: 'agent-tab' }, agentWaitingNote, agentPanel.element), onShow: agentPanel.onShow }),
      },
      {
        id: 'shell',
        label: t('Shell'),
        create: () => ({
          element: shellPanel.element,
          onShow: (options) => {
            shellPanel.onShow(options);
            if (!shellPanel.isRunning()) shellPanel.start();
          },
        }),
      },
      ...(project.status !== 'ready'
        ? [{ id: 'setup', label: t('Setup'), create: () => ({ element: setupPanel.element, onShow: setupPanel.onShow }) }]
        : []),
    ];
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
      const isWaitingForModel = !agentPanel.isRunning() && modelPicker.isTurnedOff(project.model);
      const updatedProject = await devaim.updateProject(project.id, changes);
      if (isAgentSetting) {
        project = updatedProject;
        showRestartBanner();
        if (isWaitingForModel && isStarted && project.status === 'ready' && !modelPicker.isTurnedOff(project.model)) startAgent();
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
        buildButton(t('Dismiss'), () => (errorBanner.hidden = true), { variant: 'quiet' }),
      );
      errorBanner.hidden = false;
    }
  }
}
