import { describe, expect, it } from 'vitest';
import { shallowRef } from 'vue';
import { modelsQuery, sessionHistoryQuery } from '#renderer/agents/index.ts';
import type { Project, TerminalStartRequest, TerminalStartResult } from '#shared/contract';
import { buildSessionId } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { TerminalTabId } from '../domain/workspace-tabs.ts';
import { useProjectTerminals } from './use-project-terminals.ts';

const MODELS = generateModelList({ models: ['a/one', 'a/two'].map((id) => generateModelInfo({ id, variants: [] })) });
const SIZE = { cols: 100, rows: 30 };

// The terminals of a project on a main process that answers each start when the test says so. The screens note what is
// asked of them. The focus is in the terminal named by focused, or elsewhere in the window.
async function setUpTerminals(changes: Partial<Project> = {}, { isShown = true }: { isShown?: boolean } = {}) {
  const { call: startTerminal, answers } = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
  const devaim = createFakeDevaim({
    startTerminal,
    stopTerminal: () => Promise.resolve(),
    listModels: () => Promise.resolve(MODELS),
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(modelsQuery(app.data.agents).queryKey, MODELS);
  const sessionsKey = sessionHistoryQuery(app.data.agents).queryKey;
  app.data.queryClient.setQueryData(sessionsKey, []);
  const project = shallowRef(generateProject({ status: 'ready', ...changes }));
  const canStart = shallowRef(isShown);
  const focused = shallowRef<TerminalTabId | null>(null);
  const steps: string[] = [];
  const createScreen = (tabId: TerminalTabId) => ({
    write: (data: string) => steps.push(`${tabId} writes ${data}`),
    reset: () => steps.push(`${tabId} clears`),
    focus: () => {
      focused.value = tabId;
      steps.push(`${tabId} takes the focus`);
    },
    hasFocus: () => focused.value === tabId,
    readSize: () => SIZE,
  });
  const screens = { agent: createScreen('agent'), shell: createScreen('shell'), setup: createScreen('setup') };
  const terminals = await app.mountComposable(() =>
    useProjectTerminals(() => project.value, { findScreen: (tabId) => screens[tabId], canStart: () => canStart.value }),
  );
  const launchIds = new Map<string, number>();
  let launches = 0;
  let answered = 0;
  const findWaitingStart = () => startTerminal.mock.calls[answered]?.[0].kind;

  return {
    terminals,
    devaim,
    project,
    canStart,
    focused,
    steps,
    areSessionsStale: () => app.data.queryClient.getQueryState(sessionsKey)?.isInvalidated,
    listStarts: () => startTerminal.mock.calls.map(([{ kind }]) => kind),
    change: async (next: Partial<Project>) => {
      project.value = { ...project.value, ...next };
      await settle();
    },
    // Answers the oldest start that waits.
    answer: async (error?: string) => {
      const kind = findWaitingStart();
      const answer = answers[answered];
      if (!answer || !kind) throw new Error('No start waits.');
      answered += 1;
      launches += 1;
      launchIds.set(kind, launches);
      if (error) answer.reject(new Error(error));
      else answer.resolve({ sessionId: buildSessionId(project.value.id, kind), launchId: launches, replay: '' });
      await settle();
    },
    findWaitingStart,
    end: async (kind: TerminalTabId, exitCode: number) => {
      devaim.emit('terminalExit', { sessionId: buildSessionId(project.value.id, kind), launchId: launchIds.get(kind) ?? 0, exitCode });
      await settle();
    },
  };
}

// The starts wait for a tick of Vue, then mark data stale.
async function settle(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('useProjectTerminals', () => {
  it('starts the agent of a project that is ready, at the size of its terminal, and leaves the focus to the screen', async () => {
    const { terminals, devaim, project, steps } = await setUpTerminals();

    await settle();

    expect({
      starts: devaim.startTerminal.mock.calls,
      tabs: terminals.tabs.map(({ id }) => id),
      activeTab: terminals.activeTab.value,
      steps,
    }).toEqual({
      starts: [[{ projectId: project.value.id, kind: 'agent', ...SIZE }]],
      tabs: ['agent', 'shell'],
      activeTab: 'agent',
      steps: [],
    });
  });

  it.each<{ place: string; from: TerminalTabId | null; activeTab: TerminalTabId; steps: string[] }>([
    { place: 'the terminal of the setup, which the agent then takes', from: 'setup', activeTab: 'agent', steps: ['agent takes the focus'] },
    { place: 'a document, which it does not leave', from: null, activeTab: 'agent', steps: [] },
    { place: 'the shell, whose tab stays open', from: 'shell', activeTab: 'shell', steps: [] },
  ])('runs the setup, then starts the agent once it is done, with the focus in $place', async ({ from, activeTab, steps }) => {
    const set = await setUpTerminals({ status: 'setting-up' });
    await settle();
    await set.answer();
    const whileSettingUp = {
      starts: set.listStarts(),
      activeTab: set.terminals.activeTab.value,
      tabs: set.terminals.tabs.map(({ id }) => id),
    };
    set.focused.value = from;
    set.terminals.activeTab.value = from ?? 'setup';

    await set.end('setup', 0);
    await set.change({ status: 'ready' });

    expect({ whileSettingUp, starts: set.listStarts(), activeTab: set.terminals.activeTab.value, steps: set.steps }).toEqual({
      whileSettingUp: { starts: ['setup'], activeTab: 'setup', tabs: ['agent', 'shell', 'setup'] },
      starts: ['setup', 'agent'],
      activeTab,
      steps,
    });
  });

  it('starts nothing while the user does not see the project, then what is due', async () => {
    const set = await setUpTerminals({ status: 'setting-up' }, { isShown: false });
    await settle();
    const whileHidden = set.listStarts();

    set.canStart.value = true;
    await settle();
    await set.answer();
    set.canStart.value = false;
    await set.end('setup', 0);
    await set.change({ status: 'ready' });
    const onceHiddenAgain = set.listStarts();
    set.canStart.value = true;
    await settle();

    expect({ whileHidden, onceHiddenAgain, starts: set.listStarts() }).toEqual({
      whileHidden: [],
      onceHiddenAgain: ['setup'],
      starts: ['setup', 'agent'],
    });
  });

  it('starts the agent again once the user changes what it could not start with, but not with a model that it cannot use', async () => {
    const set = await setUpTerminals({ model: 'gone/model', variant: 'default' });
    await settle();
    await set.answer('gone/model is not available');
    const counts = [set.listStarts().length];

    for (const change of [{ branch: 'dev-other' }, { model: 'gone/other' }, { model: 'a/one' }]) {
      await set.change(change);
      counts.push(set.listStarts().length);
    }
    for (const change of [{ isAutoMode: true }, { variant: null }]) {
      await set.answer('OpenCode is busy');
      await set.change(change);
      counts.push(set.listStarts().length);
    }

    expect(counts).toEqual([1, 1, 1, 2, 3, 4]);
  });

  it('starts the agent once the setup is done even with a model that it cannot use, as its terminal says why', async () => {
    const set = await setUpTerminals({ status: 'setting-up', model: 'a/one' });
    await settle();
    await set.answer();
    await set.change({ model: 'gone/model' });
    await set.end('setup', 0);

    await set.change({ status: 'ready' });

    expect(set.listStarts()).toEqual(['setup', 'agent']);
  });

  it('marks the OpenCode sessions stale as the agent starts, but not as the shell does', async () => {
    const [ready, failed] = [await setUpTerminals(), await setUpTerminals({ status: 'setup-failed' })];

    await failed.terminals.show('shell', { isFocusKept: true });
    for (const set of [ready, failed]) {
      await settle();
      await set.answer();
    }

    expect([ready, failed].map(({ areSessionsStale }) => areSessionsStale())).toEqual([true, false]);
  });

  it('starts the agent again when the user changed its settings while it could not start with the old ones', async () => {
    const set = await setUpTerminals({ model: 'a/one' });
    await settle();
    await set.change({ model: 'a/two' });
    const whileStarting = set.listStarts().length;

    await set.answer('OpenCode is busy');

    expect({ whileStarting, starts: set.listStarts().length }).toEqual({ whileStarting: 1, starts: 2 });
  });

  it('leaves an agent that ended to the user', async () => {
    const set = await setUpTerminals({ model: 'a/one' });
    await settle();
    await set.answer();
    await set.end('agent', 0);

    await set.change({ model: 'a/two' });
    set.canStart.value = false;
    await settle();
    set.canStart.value = true;
    await settle();

    expect(set.listStarts()).toEqual(['agent']);
  });

  it('offers to restart an agent whose settings changed, until it starts again', async () => {
    const set = await setUpTerminals();
    const offers: boolean[] = [];
    const note = () => offers.push(set.terminals.isRestartOffered.value);
    await settle();

    set.terminals.noteSettingsChange();
    note();
    await set.answer();
    note();
    set.terminals.run('agent');
    await settle();
    note();
    await set.answer();
    note();

    // Not while it starts, then once it runs with the old settings.
    expect(offers).toEqual([false, true, false, false]);
  });

  it('keeps the offer once the agent ended, but makes none for a change made then', async () => {
    const [changedBefore, changedAfter] = [await setUpTerminals(), await setUpTerminals()];
    for (const set of [changedBefore, changedAfter]) {
      await settle();
      await set.answer();
    }

    changedBefore.terminals.noteSettingsChange();
    await changedBefore.end('agent', 0);
    await changedAfter.end('agent', 0);
    changedAfter.terminals.noteSettingsChange();

    expect([changedBefore, changedAfter].map(({ terminals }) => terminals.isRestartOffered.value)).toEqual([true, false]);
  });

  it('runs a program again as the user asks: it opens its tab, gives it the focus, and clears it', async () => {
    const set = await setUpTerminals({ status: 'setup-failed' });
    set.terminals.activeTab.value = 'shell';
    const failures = [set.terminals.isSetupFailed.value];

    set.terminals.run('setup');
    await settle();
    failures.push(set.terminals.isSetupFailed.value);
    await set.answer();
    await set.end('setup', 3);
    failures.push(set.terminals.isSetupFailed.value);
    set.terminals.run('setup');
    await settle();
    await set.answer();
    await set.end('setup', 0);
    failures.push(set.terminals.isSetupFailed.value);

    expect({ failures, starts: set.listStarts(), activeTab: set.terminals.activeTab.value, steps: set.steps }).toEqual({
      failures: [true, false, true, false],
      starts: ['setup', 'setup'],
      activeTab: 'setup',
      steps: ['setup takes the focus', 'setup clears', 'setup takes the focus', 'setup clears'],
    });
  });

  it('starts the shell as its tab shows, and again once it ended, under what it printed', async () => {
    const set = await setUpTerminals({ status: 'setup-failed' });

    await set.terminals.show('shell', { isFocusKept: true });
    await settle();
    await set.answer();
    await set.terminals.show('shell', { isFocusKept: false });
    await set.end('shell', 0);
    await set.terminals.show('agent', { isFocusKept: false });
    const beforeLast = set.listStarts();
    await set.terminals.show('shell', { isFocusKept: false });
    await settle();

    expect({ beforeLast, starts: set.listStarts(), steps: set.steps }).toEqual({
      beforeLast: ['shell'],
      starts: ['shell', 'shell'],
      steps: ['shell takes the focus', 'agent takes the focus', 'shell takes the focus'],
    });
  });

  // The user shows and hides the project, changes its settings, restarts what they see and moves the focus, while the
  // setup and the agent start, fail and end in any order.
  it.each(Array.from({ length: 40 }, (_, seed) => ({ seed })))('keeps its promises whatever happens, walk $seed', async ({ seed }) => {
    const random = createRandom(seed);
    const pick = <Value>(values: readonly Value[]) => values[Math.floor(random() * values.length)] as Value;
    const set = await setUpTerminals({ status: pick(['setting-up', 'ready', 'setup-failed']), model: pick(['a/one', 'gone/model']) });
    const { terminals, project } = set;
    const read = (kind: TerminalTabId) => terminals.sessions[kind].state.value;
    const isModelGone = () => project.value.model === 'gone/model';
    // What the agent last tried to start with, when it failed.
    const agent: { failedWith: string | null } = { failedWith: null };
    const describeSettings = () => `${String(project.value.model)} ${String(project.value.isAutoMode)}`;
    const actions: Record<string, () => Promise<void> | void> = {
      'show or hide': () => {
        set.canStart.value = !set.canStart.value;
      },
      'pick a model': () => set.change({ model: pick(['a/one', 'a/two', 'gone/model']) }),
      'turn auto mode': () => set.change({ isAutoMode: !project.value.isAutoMode }),
      'move the focus': () => {
        set.focused.value = pick([null, terminals.activeTab.value]);
      },
      'open a tab': () => (set.canStart.value ? terminals.show(pick(terminals.tabs).id, { isFocusKept: pick([true, false]) }) : undefined),
      'restart the agent': () => {
        if (set.canStart.value && project.value.status === 'ready') terminals.run('agent');
      },
      'retry the setup': () => {
        if (set.canStart.value && terminals.isSetupFailed.value) terminals.run('setup');
      },
      'skip the setup': () => (set.canStart.value && terminals.isSetupFailed.value ? set.change({ status: 'ready' }) : undefined),
      'end the setup': async () => {
        if (read('setup') !== 'running' || project.value.status === 'ready') return;
        const exitCode = pick([0, 3]);
        await set.end('setup', exitCode);
        await set.change({ status: exitCode === 0 ? 'ready' : 'setup-failed' });
      },
      'end the agent': () => (read('agent') === 'running' ? set.end('agent', 0) : undefined),
    };
    const answerStarts = async () => {
      for (let kind = set.findWaitingStart(); kind; kind = set.findWaitingStart()) {
        const hasFailed = kind === 'agent' && (isModelGone() || random() < 0.2);
        await set.answer(hasFailed ? 'It cannot start' : undefined);
        if (kind === 'agent') agent.failedWith = hasFailed ? describeSettings() : null;
      }
    };
    await settle();
    await answerStarts();

    for (let step = 0; step < 25; step += 1) {
      const name = pick(Object.keys(actions));
      const before = { focused: set.focused.value, starts: set.listStarts().length, activeTab: terminals.activeTab.value };
      await actions[name]?.();
      await settle();
      const started = set.listStarts().slice(before.starts);
      await answerStarts();

      const context = `walk ${String(seed)}, step ${String(step)}: ${name}`;
      expect(started.filter((kind) => kind === 'agent').length, `${context}: starts of the agent at once`).toBeLessThanOrEqual(1);
      if (!set.canStart.value) expect(started, `${context}: starts while hidden`).toEqual([]);
      if (project.value.status !== 'ready') expect(read('agent'), `${context}: the agent before the end of the setup`).toBe('not-started');
      if (set.canStart.value && project.value.status === 'ready' && read('agent') === 'not-started')
        expect(isModelGone() || agent.failedWith === describeSettings(), `${context}: the agent waits for nothing`).toBe(true);
      const isUserMove = ['move the focus', 'open a tab', 'restart the agent', 'retry the setup'].includes(name);
      if (!isUserMove && before.focused !== 'setup') expect(set.focused.value, `${context}: the focus of the user`).toBe(before.focused);
      if (!isUserMove && before.focused === 'shell')
        expect(terminals.activeTab.value, `${context}: the tab of the user`).toBe(before.activeTab);
    }
  });
});

function createRandom(seed: number): () => number {
  let state = seed + 1;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}
