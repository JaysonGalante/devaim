import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { modelsQuery } from '#renderer/agents/index.ts';
import { foldersQuery, projectTypesQuery, projectsQuery } from '#renderer/projects/index.ts';
import { settingsQuery } from '#renderer/settings/index.ts';
import type { InvokeApi, MoveProjectResult, Project, ProjectChanges } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { findBranchPicker, pickBranch } from '#test-support/branch-picker.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { readDiffPath } from '#test-support/diff-path.ts';
import { generateBranchChanges } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import {
  generateAgentStep,
  generateAgentText,
  generateConversation,
  generateFileEdit,
  generateToolCall,
  generateUserMessage,
} from '#test-support/generators/conversation.ts';
import { generateConnector } from '#test-support/generators/connectors.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject, generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateReview } from '#test-support/generators/review.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { findShownIcon } from '#test-support/icons.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { ProjectShow } from '../../domain/workspace-tabs.ts';
import { HANDOFF_PLACE, type ProjectPlace, ProjectWorkspaceView } from '../../index.ts';

// happy-dom measures no character: every terminal fits 120 × 40, unless a test changes it.
const fitSize = vi.hoisted(() => ({ cols: 120, rows: 40 }));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    terminal: Terminal | null = null;
    activate(terminal: Terminal): void {
      this.terminal = terminal;
    }
    fit(): void {
      this.terminal?.resize(fitSize.cols, fitSize.rows);
    }
    dispose(): void {}
  },
}));

const TITLE = 'CSV import ignores the row limit';
const SETUP_FAILED = 'The setup failed. Read the Setup tab, then retry.';
const DEFAULT_MODEL_NOTE = /^With “OpenCode default”, OpenCode picks the model/;
const MODELS = generateModelList({
  models: [
    generateModelInfo({ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['high'] }),
    generateModelInfo({ id: 'openai/gpt-5-mini', name: 'GPT-5 mini', providerId: 'openai', variants: [] }),
  ],
});
type Terminals = 'Shell' | 'Setup';

let resizeCallbacks: Array<() => void> = [];

beforeEach(() => {
  fitSize.cols = 120;
  resizeCallbacks = [];
  // happy-dom never reports a change of size: the tests report it, as the browser would.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resizeCallbacks.push(callback);
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  // happy-dom does not hide [hidden] elements, as browsers do.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
  // A terminal has a size once its tab shows.
  const readSize = (size: number) =>
    function read(this: HTMLElement): number {
      return this.closest('[hidden]') ? 0 : size;
    };
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(readSize(800));
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(readSize(400));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.head.replaceChildren();
});

// The workspace of a project on a main process that saves what it is asked and starts every program.
async function openWorkspace({
  changes = {},
  calls = {},
  language = 'en',
  isShown = true,
  tab = null,
}: {
  changes?: Partial<Project>;
  calls?: Partial<InvokeApi>;
  language?: Language;
  isShown?: boolean;
  tab?: ProjectPlace['tab'] | null;
} = {}) {
  const { issue } = generateProject();
  let project = generateProject({
    issue: { ...issue, source: 'github', number: 101, title: TITLE },
    branch: 'dev-101-row-limit',
    ...changes,
  });
  let launchId = 0;
  const starts: string[] = [];
  const devaim = createFakeDevaim({
    startTerminal: ({ projectId, kind }) => {
      starts.push(kind);
      return Promise.resolve({ sessionId: `${projectId ?? ''}:${kind}`, launchId: (launchId += 1), replay: '' });
    },
    openConversation: () => {
      starts.push('agent');
      return Promise.resolve({ conversation: generateConversation(), changeNumber: 1 });
    },
    stopTerminal: () => Promise.resolve(),
    writeTerminal: () => undefined,
    resizeTerminal: () => undefined,
    readDevaimFile: () => Promise.resolve('# The issue'),
    fetchChanges: () => new Promise(() => undefined),
    listReviews: () => Promise.resolve([generateReview()]),
    listConnectors: () => Promise.resolve([generateConnector({ name: 'GitHub CLI' })]),
    listModels: () => Promise.resolve(MODELS),
    updateProject: (_projectId: string, next: ProjectChanges) => {
      project = { ...project, ...(next as Partial<Project>) };
      return Promise.resolve(project);
    },
    openExternal: () => Promise.resolve(),
    revealProject: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  const { queryClient } = app.data;
  const projectsKey = projectsQuery(devaim).queryKey;
  queryClient.setQueryData(projectsKey, [project]);
  queryClient.setQueryData(foldersQuery(devaim).queryKey, []);
  queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
  queryClient.setQueryData(settingsQuery(devaim).queryKey, generateSettings());
  queryClient.setQueryData(modelsQuery(devaim).queryKey, MODELS);
  let props: { projectId: string; isShown: boolean; lastShow: ProjectShow } = {
    projectId: project.id,
    isShown,
    lastShow: { place: tab && { tab, item: null } },
  };
  const { host, mounted } = await app.mountScreen(ProjectWorkspaceView, props);
  await settle();
  const update = async (next: Partial<typeof props>) => {
    props = { ...props, ...next };
    mounted.update(props);
    await settle();
  };
  return {
    host,
    devaim,
    project,
    show: (nextTab: ProjectPlace['tab'] | null = null, item: string | null = null) =>
      update({ isShown: true, lastShow: { place: nextTab && { tab: nextTab, item } } }),
    hide: () => update({ isShown: false }),
    // An event of the main process, such as once the setup ends.
    change: async (next: Partial<Project>) => {
      project = { ...project, ...next };
      devaim.emit('projectUpdated', project);
      await settle();
    },
    end: async (kind: string, exitCode: number, launch = launchId) => {
      devaim.emit('terminalExit', { sessionId: `${project.id}:${kind}`, launchId: launch, exitCode });
      await settle();
    },
    removeFromList: async () => {
      queryClient.setQueryData(projectsKey, []);
      await settle();
    },
    listStarts: () => [...starts],
    // Another project of the same window, on the same data.
    openAnother: async () => {
      const { host: otherHost } = await app.mountScreen(ProjectWorkspaceView, props);
      await settle();
      return otherHost;
    },
  };
}

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10));
  await nextTick();
}

const findAgentMessage = () => screen.getByRole('textbox', { name: 'Message the agent' });
const findTerminalInput = (name: Terminals) =>
  within(screen.getByRole('tabpanel', { name })).getByRole('textbox', { name: 'Terminal input' });
const findTitle = () => screen.getByRole('heading', { level: 1, name: TITLE });
const readSelected = (tabs: 'Documents' | 'Agent and terminals') =>
  within(screen.getByRole('tablist', { name: tabs })).getByRole('tab', { selected: true }).textContent;
const findAgentPill = () => screen.getByRole('button', { name: /^Agent: / });
const readAgentPill = () => findAgentPill().textContent.trim();
// Opens the panel of the model and the effort, and gives the list of the models.
async function openModels(): Promise<HTMLSelectElement> {
  await userEvent.click(findAgentPill());
  return screen.getByRole<HTMLSelectElement>('combobox', { name: 'Model' });
}
const listAlerts = () =>
  screen
    .queryAllByRole('alert')
    .map((alert) => alert.textContent)
    .filter(Boolean);

describe('ProjectWorkspaceView', () => {
  describe('header', () => {
    it('names the project, and says what it is about, in the language of the window', async () => {
      await openWorkspace({ changes: { type: 'bug' }, language: 'fr' });

      const workspace = screen.getByRole('region', { name: TITLE });
      const header = within(workspace);
      expect({
        type: findTitle().previousElementSibling?.textContent,
        details: header.getByText('dev-101-row-limit').parentElement?.textContent,
        autoMode: header.getByRole('switch', { name: 'Mode auto' }).closest('label')?.title,
        documents: header.getByRole('tablist', { name: 'Documents' }).textContent,
      }).toEqual({
        type: 'Investigation de bug',
        details: '#101 ↗dev-101-row-limitOuvrir le dossier',
        autoMode: expect.stringMatching(/sans demander/) as string,
        documents: 'Tableau de bordInvestigationTicketModifications',
      });
    });

    it.each<{ language: Language; move: string; remove: string }>([
      { language: 'en', move: 'Move', remove: 'Delete' },
      { language: 'fr', move: 'Déplacer', remove: 'Supprimer' },
    ])('ends with an icon to move the project and a red one to delete it, each with its tooltip ($language)', async (words) => {
      const { language, move, remove } = words;
      await openWorkspace({ language });

      const header = within(findTitle().closest('header') as HTMLElement);
      const buttons = header.getAllByRole('button').slice(-2);

      expect(buttons).toEqual([header.getByRole('button', { name: move }), header.getByRole('button', { name: remove })]);
      expect(buttons.map((button) => [findShownIcon(button), button.title, button.className])).toEqual([
        ['folder-move', move, 'icon-button'],
        ['trash', remove, 'icon-button icon-button-danger'],
      ]);
    });

    it('has no link to the issue of a project made from a title', async () => {
      const { issue } = generateProject();
      await openWorkspace({ changes: { type: 'free', issue: { ...issue, source: 'none', title: TITLE } } });

      expect({ button: screen.queryByRole('button', { name: /No issue/ }), words: screen.getByText('No issue').tagName }).toEqual({
        button: null,
        words: 'SPAN',
      });
    });

    it('opens the issue and the folder, and says why when it cannot, each time', async () => {
      const refuse = vi.fn<InvokeApi['revealProject']>().mockRejectedValue(new Error('The folder is gone'));
      const { devaim, project } = await openWorkspace({ calls: { revealProject: refuse } });

      await userEvent.click(screen.getByRole('button', { name: '#101 ↗' }));
      await userEvent.click(screen.getByRole('button', { name: 'Open folder' }));
      await settle();
      const [first] = screen.getAllByRole('alert').filter((alert) => alert.textContent);
      await userEvent.click(screen.getByRole('button', { name: 'Open folder' }));
      await settle();
      const [second] = screen.getAllByRole('alert').filter((alert) => alert.textContent);

      // A screen reader says an alert again only when it is drawn afresh.
      expect({ urls: devaim.openExternal.mock.calls, alerts: listAlerts(), isSaidAgain: first !== second }).toEqual({
        urls: [[project.issue.url]],
        alerts: ['The folder is goneDismiss'],
        isSaidAgain: true,
      });
    });

    it('follows the project, such as its new title', async () => {
      const { change, project } = await openWorkspace();

      await change({ issue: { ...project.issue, title: 'CSV import stops at 100 rows' }, isAutoMode: true, model: 'openai/gpt-5' });

      expect({
        region: screen.getByRole('region', { name: 'CSV import stops at 100 rows' }).tagName,
        isAutoMode: screen.getByRole<HTMLInputElement>('switch', { name: 'Auto mode' }).checked,
        agent: readAgentPill(),
      }).toEqual({ region: 'SECTION', isAutoMode: true, agent: 'GPT-5' });
    });

    it('shows the model and the effort on a pill, whose panel changes them and stays open', async () => {
      const { devaim, project } = await openWorkspace({ changes: { model: 'openai/gpt-5-mini' } });
      const before = { agent: readAgentPill(), panel: screen.queryByRole('dialog') };

      const model = await openModels();
      await userEvent.selectOptions(model, 'GPT-5');
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Effort' }), 'High');
      await settle();

      const panel = within(screen.getByRole('dialog', { name: 'Model and effort of the agent' }));
      expect({
        before,
        agent: readAgentPill(),
        note: panel.queryByText(DEFAULT_MODEL_NOTE),
        saved: devaim.updateProject.mock.calls,
      }).toEqual({
        before: { agent: 'GPT-5 mini', panel: null },
        agent: 'GPT-5 · High',
        note: null,
        saved: [
          [project.id, { model: 'openai/gpt-5', variant: null }],
          [project.id, { model: 'openai/gpt-5', variant: 'high' }],
        ],
      });
    });

    it('says in the panel what OpenCode may pick, only while it picks the model', async () => {
      await openWorkspace({ changes: { model: 'openai/gpt-5' } });
      const model = await openModels();
      const readNote = () => screen.queryByText(DEFAULT_MODEL_NOTE)?.tagName ?? null;
      const before = readNote();

      await userEvent.selectOptions(model, 'OpenCode default');

      expect({ before, after: readNote(), isOpen: screen.queryByRole('dialog') !== null }).toEqual({
        before: null,
        after: 'P',
        isOpen: true,
      });
    });

    it('says on the pill why the model cannot run, with its panel closed, until the user picks another one', async () => {
      const reason = 'openai/gone is not available. Pick another model.';
      await openWorkspace({ changes: { model: 'openai/gone' } });
      const pill = screen.getByRole('button', { name: 'Agent: openai/gone (not listed)', description: reason });
      const before = { icon: findShownIcon(pill), panel: screen.queryByRole('dialog') };

      const model = await openModels();
      const warning = within(screen.getByRole('dialog')).getByText(reason);
      await userEvent.selectOptions(model, 'GPT-5');
      await settle();

      expect({ before, isWarned: warning.textContent, icon: findShownIcon(pill), agent: readAgentPill() }).toEqual({
        before: { icon: 'warning', panel: null },
        isWarned: '',
        icon: 'sparkle',
        agent: 'GPT-5',
      });
      expect(screen.queryByRole('button', { description: reason })).toBeNull();
    });

    it('shows on the pill the model that the user picked while it is saved, without the reason of the one before', async () => {
      await openWorkspace({ changes: { model: 'openai/gone' }, calls: { updateProject: () => new Promise(() => undefined) } });

      await userEvent.selectOptions(await openModels(), 'GPT-5');

      expect({ agent: readAgentPill(), icon: findShownIcon(findAgentPill()) }).toEqual({ agent: 'GPT-5', icon: 'sparkle' });
    });

    it('has no accessibility violations while the panel of the model is open', async () => {
      const { host } = await openWorkspace();

      await openModels();

      expect(await listAxeViolations(host)).toEqual([]);
    });

    it('puts the model and auto mode back when they cannot be saved, and gives the focus to the title once the reason is dismissed', async () => {
      await openWorkspace({ changes: { model: 'openai/gpt-5-mini' }, calls: { updateProject: () => Promise.reject(new Error('EACCES')) } });
      const autoMode = screen.getByRole<HTMLInputElement>('switch', { name: 'Auto mode' });

      await userEvent.selectOptions(await openModels(), 'GPT-5');
      await userEvent.click(autoMode);
      await settle();
      const refused = { agent: readAgentPill(), isAutoMode: autoMode.checked, alerts: listAlerts() };
      await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

      expect({ refused, alerts: listAlerts(), focused: document.activeElement }).toEqual({
        refused: { agent: 'GPT-5 mini', isAutoMode: false, alerts: ['EACCESDismiss'] },
        alerts: [],
        focused: findTitle(),
      });
    });

    it('keeps the focus on Delete, busy while it runs, and asks once', async () => {
      const { call: deleteProject, answers } = answerWhenTold<[string], boolean>();
      await openWorkspace({ calls: { deleteProject } });
      const remove = screen.getByRole('button', { name: 'Delete' });

      await userEvent.dblClick(remove);
      const whileAsked = {
        isBusy: remove.getAttribute('aria-disabled'),
        isFocused: document.activeElement === remove,
        questions: answers.length,
      };
      answers[0]?.resolve(false);
      await settle();

      expect({ whileAsked, isBusy: remove.getAttribute('aria-disabled') }).toEqual({
        whileAsked: { isBusy: 'true', isFocused: true, questions: 1 },
        isBusy: null,
      });
    });
  });

  it('is empty once the user deleted the project', async () => {
    const { host } = await openWorkspace({ calls: { deleteProject: () => Promise.resolve(true) } });

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await settle();

    expect(host.textContent).toBe('');
  });

  it('is empty once the project went with its folder', async () => {
    const { host, removeFromList } = await openWorkspace();

    await removeFromList();

    expect(host.textContent).toBe('');
  });

  describe('terminals', () => {
    it('gives the focus to the message for the agent as the project shows, each time, and starts the agent once', async () => {
      const { show, hide, listStarts } = await openWorkspace();
      const focused = [document.activeElement === findAgentMessage()];
      screen.getByRole('button', { name: 'Move' }).focus();

      // The user clicks the open project in the sidebar, then leaves it and comes back.
      await show();
      focused.push(document.activeElement === findAgentMessage());
      await hide();
      await show();
      focused.push(document.activeElement === findAgentMessage());

      expect({ focused, starts: listStarts() }).toEqual({ focused: [true, true, true], starts: ['agent'] });
    });

    it('sends what the user types to the program of the terminal, and its end shows under it', async () => {
      const { devaim, end, project } = await openWorkspace({ tab: 'shell' });

      await userEvent.type(findTerminalInput('Shell'), 'y');
      await end('shell', 2);

      expect({
        typed: devaim.writeTerminal.mock.calls,
        ended: within(screen.getByRole('tabpanel', { name: 'Shell' })).getByRole('status').textContent,
      }).toEqual({ typed: [[`${project.id}:shell`, 'y']], ended: 'The process ended with code 2.' });
    });

    it('tells the program the new size of its terminal', async () => {
      const { devaim, project } = await openWorkspace({ tab: 'shell' });

      fitSize.cols = 90;
      for (const report of resizeCallbacks) report();

      expect(devaim.resizeTerminal.mock.calls).toEqual([[`${project.id}:shell`, 90, 40]]);
    });

    it('starts a program again from the bar under it, which says how it ended', async () => {
      const { end, listStarts } = await openWorkspace();
      await userEvent.click(screen.getByRole('tab', { name: 'Shell' }));
      await settle();
      const isInShell = document.activeElement === findTerminalInput('Shell');
      await end('shell', 3);
      const readStatus = (name: Terminals) => within(screen.getByRole('tabpanel', { name })).getByRole('status').textContent;
      const shellStatus = readStatus('Shell');

      await userEvent.click(within(screen.getByRole('tabpanel', { name: 'Shell' })).getByRole('button', { name: 'Restart' }));
      await settle();
      const focused = document.activeElement === findTerminalInput('Shell');

      expect({ isInShell, shellStatus, focused, starts: listStarts() }).toEqual({
        isInShell: true,
        shellStatus: 'The process ended with code 3.',
        focused: true,
        starts: ['agent', 'shell', 'shell'],
      });
    });

    it('keeps what the agent says while the user is in the shell, where the setup left them', async () => {
      const { devaim, change, end, project } = await openWorkspace({ changes: { status: 'setting-up' } });
      await userEvent.click(screen.getByRole('tab', { name: 'Shell' }));
      await settle();
      await end('setup', 0, 1);
      await change({ status: 'ready' });

      const entry = generateAgentStep({ parts: [generateAgentText({ text: 'Reading the brief' })] });
      devaim.emit('conversationChanged', { projectId: project.id, changes: [{ changeNumber: 2, change: { kind: 'entry-added', entry } }] });
      const selected = readSelected('Agent and terminals');
      await userEvent.click(screen.getByRole('tab', { name: 'Agent' }));

      expect({ selected, isSaid: screen.queryByText('Reading the brief') !== null }).toEqual({ selected: 'Shell', isSaid: true });
    });

    it('waits for the setup, which it runs, then starts the agent without taking the focus from a document', async () => {
      const { change, end, listStarts } = await openWorkspace({ changes: { status: 'setting-up' } });
      const whileSettingUp = {
        starts: listStarts(),
        selected: readSelected('Agent and terminals'),
        isInSetup: document.activeElement === findTerminalInput('Setup'),
      };
      const issueTab = screen.getByRole('tab', { name: 'Issue' });
      await userEvent.click(issueTab);

      await end('setup', 0);
      await change({ status: 'ready' });

      expect({
        whileSettingUp,
        starts: listStarts(),
        selected: readSelected('Agent and terminals'),
        focused: document.activeElement,
      }).toEqual({
        whileSettingUp: { starts: ['setup'], selected: 'Setup', isInSetup: true },
        starts: ['setup', 'agent'],
        selected: 'Agent',
        focused: issueTab,
      });
    });

    it('says in the tab of the agent that it waits for the setup', async () => {
      const { change } = await openWorkspace({ changes: { status: 'setting-up' } });
      await userEvent.click(screen.getByRole('tab', { name: 'Agent' }));
      const waiting = screen.queryByText('The agent starts when the setup is done.') !== null;

      await change({ status: 'ready' });

      expect({ waiting, isStillWaiting: screen.queryByText('The agent starts when the setup is done.') !== null }).toEqual({
        waiting: true,
        isStillWaiting: false,
      });
    });

    it('replaces an ended conversation with the session that received the handoff', async () => {
      const old = generateUserMessage({ text: 'In the deleted session' });
      const current = generateUserMessage({ text: 'Shared with the new session' });
      const openConversation = vi
        .fn<InvokeApi['openConversation']>()
        .mockResolvedValueOnce({ conversation: generateConversation({ entries: [old] }), changeNumber: 1 })
        .mockResolvedValue({ conversation: generateConversation({ entries: [current] }), changeNumber: 2 });
      const { project, devaim, hide, show } = await openWorkspace({ calls: { openConversation } });
      await hide();
      devaim.emit('conversationEnded', { projectId: project.id });
      devaim.emit('conversationChanged', {
        projectId: project.id,
        changes: [{ changeNumber: 2, change: { kind: 'entry-added', entry: current } }],
      });
      await settle();
      expect(screen.queryByText(current.text)).toBeNull();

      await show(HANDOFF_PLACE.tab, HANDOFF_PLACE.item);

      expect(openConversation).toHaveBeenCalledTimes(2);
      expect(screen.queryByText(old.text)).toBeNull();
      expect(screen.getAllByText(current.text)).toHaveLength(1);
    });

    it('rejoins a running agent only when setup recovers with a pending handoff', async () => {
      const { change, listStarts } = await openWorkspace();
      const handoff = { id: 'one', title: 'The total', transcript: 'User: What is the total?' };
      await change({ status: 'setup-failed', quickPromptHandoffs: [handoff] });
      expect(listStarts()).toEqual(['agent']);

      await change({ status: 'ready' });
      const afterSetup = listStarts();
      await change({ status: 'setup-failed', quickPromptHandoffs: [{ ...handoff, failed: true }] });
      await change({ status: 'ready' });

      expect(afterSetup).toEqual(['agent', 'agent']);
      expect(listStarts()).toEqual(afterSetup);
    });

    it('saves a setting without another start: the main process gives it to the agent that runs', async () => {
      const { listStarts, devaim, project } = await openWorkspace({ changes: { type: 'bug' } });

      await userEvent.click(screen.getByRole('switch', { name: 'Auto mode' }));
      await userEvent.click(await screen.findByRole('switch', { name: 'GitHub CLI' }));
      await settle();

      expect({ starts: listStarts(), saved: devaim.updateProject.mock.calls.map(([, changes]) => Object.keys(changes)) }).toEqual({
        starts: ['agent'],
        saved: [['isAutoMode'], ['disabledConnectors']],
      });
      expect(devaim.updateProject.mock.calls.every(([projectId]) => projectId === project.id)).toBe(true);
    });

    it('runs a setup that failed again, or skips it: the agent then takes the focus', async () => {
      const { end, listStarts, devaim, project } = await openWorkspace({ changes: { status: 'setup-failed' } });
      const alerts = [listAlerts()];
      await userEvent.click(screen.getByRole('button', { name: 'Retry setup' }));
      await settle();
      alerts.push(listAlerts());
      const retried = document.activeElement === findTerminalInput('Setup');
      await end('setup', 3);
      alerts.push(listAlerts());

      await userEvent.click(screen.getByRole('button', { name: 'Start the agent anyway' }));
      await settle();
      alerts.push(listAlerts());

      const failed = [`${SETUP_FAILED}Retry setupStart the agent anyway`];
      expect({
        alerts,
        retried,
        starts: listStarts(),
        changes: devaim.updateProject.mock.calls,
        focused: document.activeElement,
      }).toEqual({
        alerts: [failed, [], failed, []],
        retried: true,
        starts: ['setup', 'agent'],
        changes: [[project.id, { status: 'ready' }]],
        focused: findAgentMessage(),
      });
    });

    it('gives the focus to the message for the agent when the user starts it without the setup', async () => {
      await openWorkspace({ changes: { status: 'setup-failed' } });

      await userEvent.click(screen.getByRole('button', { name: 'Start the agent anyway' }));
      await settle();

      expect(document.activeElement).toBe(findAgentMessage());
    });

    it('keeps the conversation, with the message that the user writes, while they run the setup again', async () => {
      const { change, listStarts } = await openWorkspace();
      await userEvent.type(findAgentMessage(), 'Not finished');

      await change({ status: 'setting-up' });
      await change({ status: 'setup-failed' });

      expect({
        message: (findAgentMessage() as HTMLTextAreaElement).value,
        agentStarts: listStarts().filter((kind) => kind === 'agent').length,
      }).toEqual({
        message: 'Not finished',
        agentStarts: 1,
      });
    });

    it('goes back to the agent that runs when the user goes on without a setup that failed again', async () => {
      const { change, devaim, project } = await openWorkspace();
      await userEvent.click(screen.getByRole('tab', { name: 'Shell' }));
      await change({ status: 'setup-failed' });
      const buttons = ['Go on without it', 'Start the agent anyway'].map((name) => screen.queryByRole('button', { name }) !== null);

      await userEvent.click(screen.getByRole('button', { name: 'Go on without it' }));
      await settle();

      expect({
        buttons,
        changes: devaim.updateProject.mock.calls,
        selected: readSelected('Agent and terminals'),
        focused: document.activeElement,
      }).toEqual({
        buttons: [true, false],
        changes: [[project.id, { status: 'ready' }]],
        selected: 'Agent',
        focused: findAgentMessage(),
      });
    });

    it('keeps the focus on Start the agent anyway, busy, and says why when the project cannot be saved', async () => {
      const { call: updateProject, answers } = answerWhenTold<[string, ProjectChanges], Project>();
      const { listStarts } = await openWorkspace({ changes: { status: 'setup-failed' }, calls: { updateProject } });
      const skip = screen.getByRole('button', { name: 'Start the agent anyway' });

      await userEvent.click(skip);
      const isBusy = skip.getAttribute('aria-disabled');
      answers[0]?.reject(new Error('EACCES'));
      await settle();

      expect({
        isBusy,
        isFocused: document.activeElement === skip,
        isStillBusy: skip.getAttribute('aria-disabled'),
        starts: listStarts(),
      }).toEqual({
        isBusy: 'true',
        isFocused: true,
        isStillBusy: null,
        starts: [],
      });
      expect(listAlerts()).toContain('EACCESDismiss');
    });
  });

  describe('documents', () => {
    it('reads a document only while the user sees it, and shows what the tab of each type is about', async () => {
      const { devaim, hide, show } = await openWorkspace({ changes: { type: 'bug' } });
      const listRead = () => [...new Set(devaim.readDevaimFile.mock.calls.map(([, fileName]) => fileName))];
      const read = [listRead()];

      await userEvent.click(screen.getByRole('tab', { name: 'Issue' }));
      await settle();
      read.push(listRead());
      devaim.readDevaimFile.mockClear();
      await hide();
      await show();
      read.push(listRead());

      // The dashboard first, then the issue. Only the open tab reads again as the project shows again.
      expect(read).toEqual([['investigation-status.json'], ['investigation-status.json', 'issue.md'], ['issue.md']]);
    });

    it('shows the dashboard of the feature for a DRI project', async () => {
      const { devaim } = await openWorkspace({ changes: { type: 'dri' } });

      expect(devaim.readDevaimFile.mock.calls.map(([, fileName]) => fileName)).toContain('dri-status.json');
    });

    it('gives the focus to the open review when the user clicks its tab, but to the agent alone as the project shows', async () => {
      const { devaim, show } = await openWorkspace();
      await userEvent.click(screen.getByRole('tab', { name: 'Review' }));
      await userEvent.click(await screen.findByRole('button', { name: /^Run/ }));
      await settle();
      await userEvent.click(screen.getByRole('tab', { name: 'Issue' }));
      await userEvent.click(screen.getByRole('tab', { name: 'Review' }));
      await settle();
      const review = within(screen.getByRole('tabpanel', { name: 'Review' })).getByRole('textbox', { name: 'Terminal input' });
      const isInReview = document.activeElement === review;
      const reads = devaim.listReviews.mock.calls.length;
      screen.getByRole('button', { name: 'Move' }).focus();
      const focusPath: Array<EventTarget | null> = [];
      document.addEventListener('focusin', ({ target }) => focusPath.push(target));

      await show();

      expect({ isInReview, reads: devaim.listReviews.mock.calls.length - reads, focusPath }).toEqual({
        isInReview: true,
        reads: 1,
        focusPath: [findAgentMessage()],
      });
    });
  });

  describe('tab that the window asks for', () => {
    const describeFocus = (element: Element | null) =>
      element?.closest('[role="tab"]')?.textContent ??
      element?.getAttribute('aria-label') ??
      (element instanceof HTMLTextAreaElement ? element.labels[0]?.textContent.trim() : null);
    const readTabs = () => ({
      document: readSelected('Documents'),
      terminal: readSelected('Agent and terminals'),
      focused: describeFocus(document.activeElement),
    });

    it.each<{ tab: ProjectPlace['tab']; type: Project['type']; status?: Project['status']; expected: ReturnType<typeof readTabs> }>([
      { tab: 'changes', type: 'feature', expected: { document: 'Changes', terminal: 'Agent', focused: 'Changes' } },
      { tab: 'dashboard', type: 'bug', expected: { document: 'Dashboard', terminal: 'Agent', focused: 'Dashboard' } },
      { tab: 'agent', type: 'bug', expected: { document: 'Dashboard', terminal: 'Agent', focused: 'Message the agent' } },
      {
        ...{ tab: 'setup', type: 'free', status: 'setup-failed' },
        expected: { document: 'Issue', terminal: 'Setup', focused: 'Terminal input' },
      },
    ])('opens a project on $tab, which takes the focus', async ({ tab, type, status = 'ready', expected }) => {
      await openWorkspace({ changes: { type, status }, tab });

      expect(readTabs()).toEqual(expected);
    });

    it('opens also in a project that the user left on other tabs, which then stays there', async () => {
      const { show, hide } = await openWorkspace();
      await userEvent.click(screen.getByRole('tab', { name: 'Decisions' }));
      await userEvent.click(screen.getByRole('tab', { name: 'Shell' }));
      const shown = [];
      for (const tab of ['changes', 'agent', null] as const) {
        await hide();
        await show(tab);
        shown.push(readTabs());
      }

      expect(shown).toEqual([
        { document: 'Changes', terminal: 'Shell', focused: 'Changes' },
        { document: 'Changes', terminal: 'Agent', focused: 'Message the agent' },
        { document: 'Changes', terminal: 'Agent', focused: 'Message the agent' },
      ]);
    });

    it.each(['dashboard', 'setup'] as const)('leaves the project as it is when it has no such tab: %s', async (tab) => {
      const { show, hide } = await openWorkspace({ changes: { type: 'feature' } });
      await userEvent.click(screen.getByRole('tab', { name: 'Decisions' }));
      await hide();

      await show(tab);

      expect(readTabs()).toEqual({ document: 'Decisions', terminal: 'Agent', focused: 'Message the agent' });
    });

    it('opens the review that waits for the user, which they can answer at once, over the one opened last', async () => {
      const reviews = ['one', 'two'].map((id) => generateReview({ id }));
      const { show, hide, devaim } = await openWorkspace({ calls: { listReviews: () => Promise.resolve(reviews) } });
      await userEvent.click(screen.getByRole('tab', { name: 'Review' }));
      for (const button of await screen.findAllByRole('button', { name: /^Run/ })) {
        await userEvent.click(button);
        await settle();
      }
      await userEvent.click(screen.getByRole('tab', { name: 'Issue' }));

      for (const item of ['one', 'two', 'gone']) {
        screen.getByRole('button', { name: 'Move' }).focus();
        await hide();
        await show('review', item);
        await userEvent.keyboard('y');
      }

      expect(devaim.writeTerminal.mock.calls.map(([sessionId]) => sessionId.replace(/^.*?:/, ''))).toEqual([
        ...['review:one', 'review:two', 'review:two'],
      ]);
    });

    describe('on a branch of the changes', () => {
      const readBranch = () => findBranchPicker().getAttribute('aria-label')?.replace('Pull request or branch, ', '');

      function openBranches() {
        const branches = ['api', 'screen'].map((name) => ({ branch: name, worktreePath: `/worktrees/${name}`, repositoryId: 'default' }));
        return openWorkspace({
          changes: { repositoryId: 'default', branches },
          calls: {
            fetchBranches: () => Promise.resolve([]),
            fetchPullRequests: () => Promise.resolve([]),
            countUncommittedFiles: () => Promise.resolve({}),
          },
        });
      }

      it('shows the one that the window asks for, each time, and then the last one', async () => {
        const { show, hide } = await openBranches();
        const shown = [];

        for (const item of ['/worktrees/screen', '/worktrees/api', null]) {
          await hide();
          await show('changes', item);
          shown.push(readBranch());
        }

        expect(shown).toEqual(['screen', 'api', 'api']);
      });

      it.each(['the project shows again', 'the user clicks the tab'])('keeps the one that the user picks next, once %s', async (event) => {
        const { show, hide } = await openBranches();
        await show('changes', '/worktrees/api');
        await pickBranch('screen');

        if (event === 'the user clicks the tab') await userEvent.click(screen.getByRole('tab', { name: 'Changes' }));
        else {
          await hide();
          await show();
        }
        await settle();

        expect(readBranch()).toBe('screen');
      });
    });
  });

  describe('file that the agent changed', () => {
    const OTHER = '/worktrees/screen';
    const FILES = ['one.ts', 'two.ts'].map((path) => generateChangedFile({ path }));

    async function openWithEdits() {
      const edits = ['one.ts', 'two.ts'].map((name) => generateFileEdit({ path: `${OTHER}/${name}` }));
      const step = generateAgentStep({ parts: [generateToolCall({ toolName: 'patch', status: 'done', edits })] });
      return openWorkspace({
        changes: { repositoryId: 'default', branches: [{ branch: 'screen', worktreePath: OTHER, repositoryId: 'default' }] },
        calls: {
          openConversation: () => Promise.resolve({ conversation: generateConversation({ entries: [step] }), changeNumber: 1 }),
          fetchChanges: () => Promise.resolve(generateBranchChanges({ uncommitted: FILES })),
          fetchDiff: () => Promise.resolve(generateDiffOfFile('@@ -1 +1 @@\n-old\n+new\n')),
          fetchBranches: () => Promise.resolve([]),
          fetchPullRequests: () => Promise.resolve([]),
        },
      });
    }
    const openFile = async (file: string) => {
      await userEvent.click(screen.getByRole('button', { name: `Open in Changes: screen/${file}` }));
      await settle();
    };

    it('opens in the Changes tab on its branch, each time, and stays as the user leaves it once the project shows again', async () => {
      const { host, show, hide } = await openWithEdits();
      const paths = [];

      for (const file of ['one.ts', 'two.ts', 'one.ts']) {
        await openFile(file);
        paths.push(readDiffPath(host));
      }
      const opened = { tab: readSelected('Documents'), branch: findBranchPicker().getAttribute('aria-label') };
      await userEvent.click(within(screen.getByRole('group', { name: 'Changed files' })).getByTitle('two.ts'));
      await hide();
      await show();

      expect({ paths, opened, atTheEnd: readDiffPath(host) }).toEqual({
        paths: ['one.ts', 'two.ts', 'one.ts'],
        opened: { tab: 'Changes', branch: 'Pull request or branch, screen' },
        atTheEnd: 'two.ts',
      });
    });

    it('is among those that the header of the conversation counts, which opens the branch of the project', async () => {
      await openWithEdits();
      await openFile('one.ts');

      await userEvent.click(screen.getByRole('button', { name: '2 files changed, open Changes' }));
      await settle();

      expect({ tab: readSelected('Documents'), isOnOther: findBranchPicker().getAttribute('aria-label')?.endsWith('screen') }).toEqual({
        tab: 'Changes',
        isOnOther: false,
      });
    });
  });

  it('reads the work of a sub-agent again only while the conversation is the open tab', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const call = generateToolCall({ toolName: 'subagent', status: 'done', subAgentId: 'ses_2' });
    const entries = [generateAgentStep({ parts: [call] })];
    const conversation = generateConversation({ entries, isWorking: true, workingSubAgentIds: ['ses_2'] });
    const readSubAgent = vi.fn<InvokeApi['readSubAgent']>().mockResolvedValue([]);
    await openWorkspace({ calls: { openConversation: () => Promise.resolve({ conversation, changeNumber: 1 }), readSubAgent } });
    await userEvent.click(screen.getByText('Asked a sub-agent'));
    await vi.advanceTimersByTimeAsync(2100);
    const whileOpen = readSubAgent.mock.calls.length;

    await userEvent.click(screen.getByRole('tab', { name: 'Shell' }));
    const { length: before } = readSubAgent.mock.calls;
    await vi.advanceTimersByTimeAsync(5000);

    expect({ isReadWhileOpen: whileOpen > 1, behindTheShell: readSubAgent.mock.calls.length - before }).toEqual({
      isReadWhileOpen: true,
      behindTheShell: 0,
    });
  });

  describe('move', () => {
    const DESTINATIONS = { repositories: generateSettings().repositories };
    const moveTo = (project: Project, reason: MoveProjectResult['cleanup']['reason'] = null): MoveProjectResult => ({
      project: { ...project, branch: 'main-101-moved', worktreePath: '/worktrees/moved' },
      cleanup: { status: reason ? 'kept-unsafe' : 'deleted', worktreePath: project.worktreePath, branch: project.branch, reason },
    });

    async function openMove(reason: MoveProjectResult['cleanup']['reason'] = null) {
      const { call: moveProject, answers } = answerWhenTold<[string, unknown], MoveProjectResult>();
      const workspace = await openWorkspace({
        changes: { type: 'bug', repositoryId: DESTINATIONS.repositories[0]?.id },
        calls: {
          moveProject,
          suggestBranches: () => Promise.resolve({ bug: 'main-101-moved', dri: '', feature: '', free: '' }),
        },
      });
      await userEvent.click(screen.getByRole('tab', { name: 'Issue' }));
      await userEvent.click(screen.getByRole('button', { name: 'Move' }));
      await settle();
      return {
        ...workspace,
        confirm: () => userEvent.click(screen.getByRole('button', { name: 'Move project' })),
        finish: async (next = reason) => {
          answers.at(-1)?.resolve(moveTo(workspace.project, next));
          await settle();
        },
      };
    }

    it('opens the project again at its new place, with its first document, another start of its agent, and why the old folder was kept', async () => {
      const { confirm, finish, listStarts, devaim, project } = await openMove(text('projects.moveProject.keptUncommittedOne'));
      await confirm();
      // The main process ends the agent before it moves the project. The window waits for the new place.
      devaim.emit('conversationEnded', { projectId: project.id });
      await settle();
      const startsWhileMoving = listStarts();

      await finish();

      const notice = screen.getByText('The old worktree and branch were kept: 1 uncommitted change.');
      expect({
        dialog: screen.queryByRole('dialog'),
        branch: screen.getByText('main-101-moved').className,
        document: readSelected('Documents'),
        startsWhileMoving,
        starts: listStarts(),
        focused: document.activeElement,
        role: notice.closest('[role]')?.getAttribute('role'),
      }).toEqual({
        dialog: null,
        branch: 'mono',
        document: 'Dashboard',
        startsWhileMoving: ['agent'],
        starts: ['agent', 'agent'],
        focused: findAgentMessage(),
        role: 'status',
      });

      await userEvent.click(screen.getByRole('button', { name: 'Close' }));

      expect({ notice: notice.isConnected, focused: document.activeElement }).toEqual({
        notice: false,
        focused: findTitle(),
      });
    });

    it('opens on its first tabs at its new place, until the window asks for one again', async () => {
      const { show, confirm, finish } = await openMove();
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await show('changes');
      await userEvent.click(screen.getByRole('button', { name: 'Move' }));
      await settle();

      await confirm();
      await finish();

      const atFirst = [readSelected('Documents'), document.activeElement === findAgentMessage()];
      await show('changes');

      expect({ atFirst, asked: readSelected('Documents') }).toEqual({ atFirst: ['Dashboard', true], asked: 'Changes' });
    });

    it('forgets what became of an earlier folder once the project moved again', async () => {
      const { confirm, finish } = await openMove(text('projects.moveProject.keptUncommittedOne'));
      await confirm();
      await finish();
      const afterFirst = screen.queryByRole('button', { name: 'Close' }) !== null;

      await userEvent.click(screen.getByRole('button', { name: 'Move' }));
      await settle();
      await confirm();
      await finish(null);

      expect({ afterFirst, afterSecond: screen.queryByRole('button', { name: 'Close' }) !== null }).toEqual({
        afterFirst: true,
        afterSecond: false,
      });
    });

    it('says nothing of the old folder once it is deleted', async () => {
      const { confirm, finish } = await openMove();
      await confirm();

      await finish();

      expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    });

    it('starts no agent in the folder that the project leaves, but does once the user cancels', async () => {
      const workspace = await openWorkspace({
        changes: { type: 'bug', status: 'setting-up' },
        calls: { suggestBranches: () => new Promise(() => undefined) },
      });
      await userEvent.click(screen.getByRole('button', { name: 'Move' }));
      await settle();
      await workspace.end('setup', 0);
      await workspace.change({ status: 'ready' });
      const whileMoving = workspace.listStarts();

      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await settle();

      expect({ whileMoving, starts: workspace.listStarts() }).toEqual({ whileMoving: ['setup'], starts: ['setup', 'agent'] });
    });
  });

  it('hides with what it runs, and starts nothing before it shows', async () => {
    const { host, listStarts, show, devaim } = await openWorkspace({ isShown: false });
    const whileHidden = { isHidden: host.querySelector('section')?.hidden, starts: listStarts() };

    await show();

    expect({
      whileHidden,
      isHidden: host.querySelector('section')?.hidden,
      starts: listStarts(),
      stops: devaim.stopTerminal.mock.calls,
    }).toEqual({
      whileHidden: { isHidden: true, starts: [] },
      isHidden: false,
      starts: ['agent'],
      stops: [],
    });
  });

  it('keeps the split between the documents and the terminals that the user chose, for every project', async () => {
    localStorage.setItem('workspaceSplit', '0.4');
    const { host, openAnother } = await openWorkspace();
    const hosts = [host, await openAnother()];
    const readSplits = () => hosts.map((each) => within(each).getByRole('separator').getAttribute('aria-valuenow'));
    const before = readSplits();
    within(host).getByRole('separator').focus();

    await userEvent.keyboard('{ArrowRight}');

    expect({ before, after: readSplits(), stored: localStorage.getItem('workspaceSplit') }).toEqual({
      before: ['40', '40'],
      after: ['42', '42'],
      stored: '0.42000000000000004',
    });
  });

  it('has no accessibility violations, with its banners shown', async () => {
    const { host } = await openWorkspace({
      changes: { status: 'setup-failed' },
      calls: { revealProject: () => Promise.reject(new Error('The folder is gone')) },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Open folder' }));
    await settle();

    expect({ alerts: listAlerts().length, violations: await listAxeViolations(host) }).toEqual({ alerts: 2, violations: [] });
  });
});
