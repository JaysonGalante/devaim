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
  const agentWaitingNote = h('p', { class: 'empty-state' }, t('projects.workspace.waitingForSetup'));
  const restartBanner = h(
    'div',
    { class: 'banner', role: 'status', hidden: true },
    h('span', {}, t('projects.workspace.restartHint')),
    buildButton(t('projects.workspace.restartAgent'), restartAgent, { variant: 'primary' }),
  );
  const setupFailedBanner = h(
    'div',
    { class: 'banner banner-danger', role: 'alert', hidden: true },
    h('span', {}, t('projects.workspace.setupFailed')),
    buildButton(t('projects.workspace.retrySetup'), retrySetup),
    buildButton(t('projects.workspace.startAnyway'), () => changeProject({ status: 'ready' }, { isAgentSetting: false }), {
      variant: 'quiet',
    }),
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
  const documentTabs = createTabGroup(buildDocumentTabs(), {
    label: t('projects.workspace.documents'),
    idPrefix: `documents-${project.id}`,
  });
  const terminalTabs = createTabGroup(buildTerminalTabs(), {
    label: t('projects.workspace.terminals'),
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
          h(
            'button',
            { class: 'link-button', type: 'button', onClick: () => devaim.revealProject(project.id) },
            t('projects.workspace.openFolder'),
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
            title: t('projects.workspace.autoModeHint'),
          },
          h('span', { class: 'field-inline-label' }, t('projects.workspace.autoMode')),
          autoModeSwitch,
        ),
        buildButton(t('common.delete'), () => onDelete(project.id), { variant: 'danger-quiet', size: 'regular' }),
      ),
    );
  }

  function buildDocumentTabs(): Tab[] {
    const issueTab: Tab = {
      id: 'issue',
      label: t('projects.workspace.issue'),
      create: () =>
        createMarkdownFilePanel({
          projectId: project.id,
          fileName: 'issue.md',
          title: t('projects.workspace.issue'),
          emptyText: t('projects.workspace.noIssue'),
          actions: [
            buildButton(t('projects.workspace.refreshIssue'), () => runSafely(() => devaim.refreshIssue(project.id)), { variant: 'quiet' }),
          ],
        }),
    };
    const changesTab: Tab = { id: 'changes', label: t('projects.workspace.changes'), create: () => createChangesPanel(project) };
    const gitTreeTab: Tab = { id: 'git-tree', label: t('projects.workspace.gitTree'), create: () => createGitTreePanel(project) };
    const tabsByType: Record<Project['type'], Tab[]> = {
      bug: [
        {
          id: 'dashboard',
          label: t('projects.workspace.dashboard'),
          create: () => createBugDashboard(project, { onAgentSettingsChange: showRestartBanner }),
        },
        {
          id: 'investigation',
          label: t('projects.workspace.investigation'),
          create: () =>
            createMarkdownEditor({
              projectId: project.id,
              fileName: 'investigation.md',
              placeholder: t('projects.workspace.editorPlaceholder'),
            }),
        },
        issueTab,
        changesTab,
      ],
      dri: [
        { id: 'dashboard', label: t('projects.workspace.dashboard'), create: () => createDriDashboard(project) },
        { id: 'mockups', label: t('projects.workspace.mockups'), create: () => createMockupsPanel(project) },
        issueTab,
        changesTab,
      ],
      feature: [
        issueTab,
        {
          id: 'decisions',
          label: t('projects.workspace.decisions'),
          create: () =>
            createMarkdownFilePanel({
              projectId: project.id,
              fileName: 'decisions.md',
              title: t('projects.workspace.decisionsTitle'),
              emptyText: t('projects.workspace.noDecisionYet'),
            }),
        },
        gitTreeTab,
        { id: 'review', label: t('projects.workspace.review'), create: () => createReviewPanel(project) },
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
        label: t('common.agent'),
        create: () => ({ element: h('div', { class: 'agent-tab' }, agentWaitingNote, agentPanel.element), onShow: agentPanel.onShow }),
      },
      {
        id: 'shell',
        label: t('projects.workspace.shell'),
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
              label: t('projects.workspace.setup'),
              create: () => ({ element: setupPanel.element, onShow: setupPanel.onShow }),
            },
          ]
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
        buildButton(t('projects.workspace.dismiss'), () => (errorBanner.hidden = true), { variant: 'quiet' }),
      );
      errorBanner.hidden = false;
    }
  }
}
