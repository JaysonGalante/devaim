import { describe, expect, it } from 'vitest';
import { shallowRef } from 'vue';
import type { Project, TerminalStartRequest, TerminalStartResult } from '#shared/contract';
import { buildSessionId } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { ProgramTabId, TerminalTabId } from '../domain/workspace-tabs.ts';
import { useProjectTerminals } from './use-project-terminals.ts';

const SIZE = { cols: 100, rows: 30 };

// The tabs of a project on a main process that answers each start when the test says so. The screens note what is
// asked of them. The focus is in the tab named by focused, or elsewhere in the window.
async function setUpTerminals(changes: Partial<Project> = {}, { isShown = true }: { isShown?: boolean } = {}) {
  const { call: startTerminal, answers } = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
  const devaim = createFakeDevaim({
    startTerminal,
    stopTerminal: () => Promise.resolve(),
  });
  const app = createScreenApp({ devaim });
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
    useProjectTerminals(() => project.value, {
      findScreen: (tabId) => screens[tabId],
      findMessage: () => screens.agent,
      canStart: () => canStart.value,
    }),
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
    end: async (kind: ProgramTabId, exitCode: number) => {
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
  it.each<{ place: string; from: TerminalTabId | null; activeTab: TerminalTabId; steps: string[] }>([
    { place: 'the terminal of the setup: the message takes it', from: 'setup', activeTab: 'agent', steps: ['agent takes the focus'] },
    { place: 'a document, which it does not leave', from: null, activeTab: 'agent', steps: [] },
    { place: 'the shell, whose tab stays open', from: 'shell', activeTab: 'shell', steps: [] },
  ])('runs the setup, then shows the agent as it starts, with the focus in $place', async ({ from, activeTab, steps }) => {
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
    set.terminals.showAgentStart();
    await settle();

    expect({ whileSettingUp, activeTab: set.terminals.activeTab.value, steps: set.steps }).toEqual({
      whileSettingUp: { starts: ['setup'], activeTab: 'setup', tabs: ['agent', 'shell', 'setup'] },
      activeTab,
      steps,
    });
  });

  it('opens a project that is ready on its agent, and runs nothing in a terminal', async () => {
    const { terminals, listStarts } = await setUpTerminals();
    await settle();

    expect({ tabs: terminals.tabs.map(({ id }) => id), activeTab: terminals.activeTab.value, starts: listStarts() }).toEqual({
      tabs: ['agent', 'shell'],
      activeTab: 'agent',
      starts: [],
    });
  });

  it('runs the setup only once the user sees the project', async () => {
    const set = await setUpTerminals({ status: 'setting-up' }, { isShown: false });
    await settle();
    const whileHidden = set.listStarts();

    set.canStart.value = true;
    await settle();

    expect({ whileHidden, starts: set.listStarts() }).toEqual({ whileHidden: [], starts: ['setup'] });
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

  // The user shows and hides the project, opens its tabs and moves the focus, while the setup runs, ends and leaves the agent start.
  it.each(Array.from({ length: 40 }, (_, seed) => ({ seed })))('keeps its promises whatever happens, walk $seed', async ({ seed }) => {
    const random = createRandom(seed);
    const pick = <Value>(values: readonly Value[]) => values[Math.floor(random() * values.length)] as Value;
    const set = await setUpTerminals({ status: pick(['setting-up', 'ready', 'setup-failed']) });
    const { terminals, project } = set;
    const actions: Record<string, () => Promise<void> | void> = {
      'show or hide': () => {
        set.canStart.value = !set.canStart.value;
      },
      'move the focus': () => {
        set.focused.value = pick([null, terminals.activeTab.value]);
      },
      'open a tab': () => (set.canStart.value ? terminals.show(pick(terminals.tabs).id, { isFocusKept: pick([true, false]) }) : undefined),
      'retry the setup': () => {
        if (set.canStart.value && terminals.isSetupFailed.value) terminals.run('setup');
      },
      'end the setup': async () => {
        if (terminals.sessions.setup.state.value !== 'running' || project.value.status === 'ready') return;
        const exitCode = pick([0, 3]);
        await set.end('setup', exitCode);
        await set.change({ status: exitCode === 0 ? 'ready' : 'setup-failed' });
      },
      'start the agent': () => {
        if (set.canStart.value && project.value.status === 'ready') terminals.showAgentStart();
      },
    };
    const answerStarts = async () => {
      while (set.findWaitingStart()) await set.answer();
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
      if (!set.canStart.value) expect(started, `${context}: starts while hidden`).toEqual([]);
      const isUserMove = ['move the focus', 'open a tab', 'retry the setup'].includes(name);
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
