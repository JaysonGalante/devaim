import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick, shallowRef } from 'vue';
import type { InvokeApi, TerminalStartRequest, TerminalStartResult } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { type SessionScreen, useTerminalSession } from './use-terminal-session.ts';

const CLAUDE = 'global:claude-login';
const GITHUB = 'global:gh-login';

// The screen of the session, which records what the session asks of it, in order.
function createFakeScreen(size: { cols: number; rows: number } | null = { cols: 120, rows: 40 }) {
  const steps: string[] = [];
  const screen: SessionScreen = {
    write: (data) => steps.push(`write ${data}`),
    reset: () => steps.push('reset'),
    focus: () => steps.push('focus'),
    readSize: () => size,
  };
  return { screen, steps };
}

function started(sessionId: string, launchId: number, replay = ''): TerminalStartResult {
  return { sessionId, launchId, replay };
}

async function setUpSession(calls: Partial<InvokeApi>, size?: { cols: number; rows: number } | null) {
  const devaim = createFakeDevaim({
    stopTerminal: () => Promise.resolve(),
    writeTerminal: () => undefined,
    resizeTerminal: () => undefined,
    ...calls,
  });
  const app = createScreenApp({ devaim });
  const { screen, steps } = createFakeScreen(size);
  const onExit = vi.fn<(kind: string, exitCode: number) => void>();
  const screenRef = shallowRef<SessionScreen | null>(screen);
  let session: ReturnType<typeof useTerminalSession> | undefined;
  const { island } = await app.mountScreen(
    defineComponent(() => {
      session = useTerminalSession(screenRef, { onExit });
      return () => null;
    }),
    {},
  );
  if (!session) throw new Error('The screen did not call useTerminalSession().');
  return { devaim, island, session, steps, onExit, screenRef };
}

function sendOutput(devaim: FakeDevaim, sessionId: string, launchId: number, data: string): void {
  devaim.emit('terminalData', { sessionId, launchId, data });
}

function sendExit(devaim: FakeDevaim, sessionId: string, launchId: number, exitCode: number): void {
  devaim.emit('terminalExit', { sessionId, launchId, exitCode });
}

describe('useTerminalSession', () => {
  it('shows no program until the first run', async () => {
    const { session, devaim } = await setUpSession({});

    expect({ kind: session.kind.value, status: session.status.value, starts: devaim.startTerminal.mock.calls.length }).toEqual({
      kind: null,
      status: null,
      starts: 0,
    });
  });

  it('runs a program of the window at the size of its screen, after giving it the focus and clearing it, and shows what it printed before', async () => {
    const { session, devaim, steps } = await setUpSession({ startTerminal: () => Promise.resolve(started(CLAUDE, 1, 'Opening… ')) });

    await session.run('claude-login');

    expect({ kind: session.kind.value, steps, starts: devaim.startTerminal.mock.calls }).toEqual({
      kind: 'claude-login',
      steps: ['focus', 'reset', 'write Opening… '],
      starts: [[{ projectId: null, kind: 'claude-login', cols: 120, rows: 40 }]],
    });
  });

  it('starts at the size of a terminal that has not measured its screen yet when the screen is not drawn', async () => {
    const { session, devaim } = await setUpSession({ startTerminal: () => Promise.resolve(started(CLAUDE, 1)) }, null);

    await session.run('claude-login');

    expect(devaim.startTerminal).toHaveBeenCalledWith({ projectId: null, kind: 'claude-login', cols: 80, rows: 24 });
  });

  it('shows the output of its launch only', async () => {
    const { session, devaim, steps } = await setUpSession({ startTerminal: () => Promise.resolve(started(CLAUDE, 2)) });
    await session.run('claude-login');

    sendOutput(devaim, CLAUDE, 2, 'Login successful.');
    sendOutput(devaim, CLAUDE, 1, 'from an earlier launch');
    sendOutput(devaim, GITHUB, 2, 'from another session');

    expect(steps).toEqual(['focus', 'reset', 'write Login successful.']);
  });

  it('shows what the program printed and how it ended while the start was answered, once it is', async () => {
    const { call: startTerminal, answers } = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
    const { session, devaim, steps, onExit } = await setUpSession({ startTerminal });
    const running = session.run('claude-login');
    await vi.waitUntil(() => answers.length === 1);

    sendOutput(devaim, CLAUDE, 3, 'Login successful.');
    sendExit(devaim, CLAUDE, 3, 0);
    answers[0]?.resolve(started(CLAUDE, 3));
    await running;

    expect({ steps, status: session.status.value, exits: onExit.mock.calls }).toEqual({
      steps: ['focus', 'reset', 'write Login successful.'],
      status: text('shared.terminal.exited', { code: 0 }),
      exits: [['claude-login', 0]],
    });
  });

  it('says how the program ended, reports it, and sends it nothing more', async () => {
    const { session, devaim, onExit } = await setUpSession({ startTerminal: () => Promise.resolve(started(GITHUB, 4)) });
    await session.run('gh-login');

    sendExit(devaim, GITHUB, 4, 4);
    session.input('y');
    session.resize({ cols: 100, rows: 30 });

    expect({
      status: session.status.value,
      exits: onExit.mock.calls,
      writes: devaim.writeTerminal.mock.calls,
      resizes: devaim.resizeTerminal.mock.calls,
    }).toEqual({ status: text('shared.terminal.exited', { code: 4 }), exits: [['gh-login', 4]], writes: [], resizes: [] });
  });

  it('ignores the end of an earlier launch and of another session', async () => {
    const { session, devaim, onExit } = await setUpSession({ startTerminal: () => Promise.resolve(started(GITHUB, 5)) });
    await session.run('gh-login');

    sendExit(devaim, GITHUB, 4, 1);
    sendExit(devaim, CLAUDE, 5, 1);

    expect({ status: session.status.value, exits: onExit.mock.calls }).toEqual({ status: null, exits: [] });
  });

  it('sends what the user types and the new size of the screen to the program while it runs', async () => {
    const { session, devaim } = await setUpSession({ startTerminal: () => Promise.resolve(started(CLAUDE, 1)) });
    session.input('ignored before the start');
    await session.run('claude-login');

    session.input('\r');
    session.resize({ cols: 100, rows: 30 });

    expect({ writes: devaim.writeTerminal.mock.calls, resizes: devaim.resizeTerminal.mock.calls }).toEqual({
      writes: [[CLAUDE, '\r']],
      resizes: [[CLAUDE, 100, 30]],
    });
  });

  it('says why the program could not start, in the words of the error', async () => {
    const { session, devaim } = await setUpSession({ startTerminal: () => Promise.reject(new Error('spawn gh ENOENT')) });

    await session.run('gh-login');
    session.input('y');

    expect({ status: session.status.value, writes: devaim.writeTerminal.mock.calls }).toEqual({
      status: text('shared.terminal.startFailed', { error: text('errors.unexpected', { message: 'spawn gh ENOENT' }) }),
      writes: [],
    });
  });

  it('stops the program, clears the screen and starts it again on Restart, and forgets how it ended', async () => {
    const startTerminal = vi
      .fn<(request: TerminalStartRequest) => Promise<TerminalStartResult>>()
      .mockResolvedValueOnce(started(CLAUDE, 1))
      .mockResolvedValueOnce(started(CLAUDE, 2));
    const { session, devaim, steps } = await setUpSession({ startTerminal });
    await session.run('claude-login');
    sendOutput(devaim, CLAUDE, 1, 'first');

    await session.restart();
    sendOutput(devaim, CLAUDE, 1, 'from the stopped launch');
    sendOutput(devaim, CLAUDE, 2, 'second');

    expect({ steps, stops: devaim.stopTerminal.mock.calls, status: session.status.value }).toEqual({
      steps: ['focus', 'reset', 'write first', 'reset', 'write second'],
      stops: [[CLAUDE]],
      status: null,
    });
  });

  it('starts a program that ended again on Restart, without stopping it', async () => {
    const startTerminal = vi
      .fn<(request: TerminalStartRequest) => Promise<TerminalStartResult>>()
      .mockResolvedValueOnce(started(CLAUDE, 1))
      .mockResolvedValueOnce(started(CLAUDE, 2));
    const { session, devaim } = await setUpSession({ startTerminal });
    await session.run('claude-login');
    sendExit(devaim, CLAUDE, 1, 0);

    await session.restart();

    expect({ starts: startTerminal.mock.calls.length, stops: devaim.stopTerminal.mock.calls, status: session.status.value }).toEqual({
      starts: 2,
      stops: [],
      status: null,
    });
  });

  it('ignores the end of the launch it stops on Restart, and reports nothing', async () => {
    const startTerminal = vi
      .fn<(request: TerminalStartRequest) => Promise<TerminalStartResult>>()
      .mockResolvedValueOnce(started(CLAUDE, 1))
      .mockResolvedValueOnce(started(CLAUDE, 2));
    const { call: stopTerminal, answers: stops } = answerWhenTold<[string], undefined>();
    const { session, devaim, onExit } = await setUpSession({ startTerminal, stopTerminal });
    await session.run('claude-login');

    const restarting = session.restart();
    await vi.waitUntil(() => stops.length === 1);
    sendExit(devaim, CLAUDE, 1, 130);
    stops[0]?.resolve(undefined);
    await restarting;

    expect({ status: session.status.value, exits: onExit.mock.calls, starts: startTerminal.mock.calls.length }).toEqual({
      status: null,
      exits: [],
      starts: 2,
    });
  });

  it('stops nothing when the user runs the same kind again while its start is answered', async () => {
    const { call: startTerminal, answers } = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
    const { session, devaim, steps } = await setUpSession({ startTerminal });
    const first = session.run('claude-login');
    await vi.waitUntil(() => answers.length === 1);
    const second = session.run('claude-login');
    await vi.waitUntil(() => answers.length === 2);

    answers[0]?.resolve(started(CLAUDE, 1));
    await first;
    answers[1]?.resolve(started(CLAUDE, 1, 'replay'));
    await second;
    sendOutput(devaim, CLAUDE, 1, 'output');

    expect({ stops: devaim.stopTerminal.mock.calls, steps }).toEqual({
      stops: [],
      steps: ['focus', 'reset', 'focus', 'reset', 'write replay', 'write output'],
    });
  });

  it('shows the program of another kind once the program of the last kind has stopped', async () => {
    const startTerminal = vi
      .fn<(request: TerminalStartRequest) => Promise<TerminalStartResult>>()
      .mockResolvedValueOnce(started(CLAUDE, 1))
      .mockResolvedValueOnce(started(GITHUB, 1));
    const { call: stopTerminal, answers: stops } = answerWhenTold<[string], undefined>();
    const { session } = await setUpSession({ startTerminal, stopTerminal });
    await session.run('claude-login');
    const show = vi.fn(() => undefined);

    const running = session.run('gh-login', show);
    await vi.waitUntil(() => stops.length === 1);
    const whileStopping = { shows: show.mock.calls.length, kind: session.kind.value };
    stops[0]?.resolve(undefined);
    await running;

    expect({ whileStopping, shows: show.mock.calls.length, kind: session.kind.value }).toEqual({
      whileStopping: { shows: 0, kind: 'claude-login' },
      shows: 1,
      kind: 'gh-login',
    });
  });

  it('runs a program of the same kind again from the start', async () => {
    const startTerminal = vi
      .fn<(request: TerminalStartRequest) => Promise<TerminalStartResult>>()
      .mockResolvedValueOnce(started(CLAUDE, 1))
      .mockResolvedValueOnce(started(CLAUDE, 2));
    const { session, devaim, steps } = await setUpSession({ startTerminal });
    await session.run('claude-login');

    await session.run('claude-login');

    expect({ steps, stops: devaim.stopTerminal.mock.calls }).toEqual({ steps: ['focus', 'reset', 'focus', 'reset'], stops: [[CLAUDE]] });
  });

  it('stops the program of another kind before it runs a program, and forgets how it ended', async () => {
    const startTerminal = vi
      .fn<(request: TerminalStartRequest) => Promise<TerminalStartResult>>()
      .mockResolvedValueOnce(started(CLAUDE, 1))
      .mockResolvedValueOnce(started(GITHUB, 1));
    const stopTerminal = vi.fn<(sessionId: string) => Promise<void>>(() => Promise.resolve());
    const { session, devaim, steps, onExit } = await setUpSession({ startTerminal, stopTerminal });
    await session.run('claude-login');
    let kindWhileStopping: string | null = null;
    stopTerminal.mockImplementationOnce(() => {
      kindWhileStopping = session.kind.value;
      return Promise.resolve();
    });

    await session.run('gh-login');
    sendOutput(devaim, CLAUDE, 1, 'from the stopped program');
    sendExit(devaim, CLAUDE, 1, 0);
    sendOutput(devaim, GITHUB, 1, 'GitHub');

    expect({
      kindWhileStopping,
      kind: session.kind.value,
      stops: stopTerminal.mock.calls,
      starts: startTerminal.mock.calls.map(([request]) => request.kind),
      steps,
      exits: onExit.mock.calls,
    }).toEqual({
      kindWhileStopping: 'claude-login',
      kind: 'gh-login',
      stops: [[CLAUDE]],
      starts: ['claude-login', 'gh-login'],
      steps: ['focus', 'reset', 'focus', 'reset', 'write GitHub'],
      exits: [],
    });
  });

  it('forgets how the program of the last kind ended before the screen of another kind shows', async () => {
    const startTerminal = vi
      .fn<(request: TerminalStartRequest) => Promise<TerminalStartResult>>()
      .mockResolvedValueOnce(started(CLAUDE, 1))
      .mockResolvedValueOnce(started(GITHUB, 1));
    const { session, devaim, screenRef } = await setUpSession({ startTerminal });
    await session.run('claude-login');
    sendExit(devaim, CLAUDE, 1, 0);
    const statusWhenShown: unknown[] = [];
    screenRef.value = { ...createFakeScreen().screen, focus: () => statusWhenShown.push(session.status.value) };

    await session.run('gh-login');

    expect(statusWhenShown).toEqual([null]);
  });

  it('stops the program of a kind that started after the user ran another kind, and shows only the last one', async () => {
    const { call: startTerminal, answers } = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
    const { session, devaim, steps } = await setUpSession({ startTerminal });
    const first = session.run('claude-login');
    await vi.waitUntil(() => answers.length === 1);
    const second = session.run('gh-login');
    await vi.waitUntil(() => answers.length === 2);

    answers[0]?.resolve(started(CLAUDE, 7, 'claude replay'));
    await first;
    sendOutput(devaim, GITHUB, 8, 'while GitHub starts');
    answers[1]?.resolve(started(GITHUB, 8));
    await second;
    session.input('y');

    expect({
      steps,
      stops: devaim.stopTerminal.mock.calls,
      writes: devaim.writeTerminal.mock.calls,
      status: session.status.value,
    }).toEqual({
      steps: ['focus', 'reset', 'focus', 'reset', 'write while GitHub starts'],
      stops: [[CLAUDE]],
      writes: [[GITHUB, 'y']],
      status: null,
    });
  });

  it('says nothing of a start that failed after the user ran another kind', async () => {
    const { call: startTerminal, answers } = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
    const { session } = await setUpSession({ startTerminal });
    const first = session.run('claude-login');
    await vi.waitUntil(() => answers.length === 1);
    const second = session.run('gh-login');
    await vi.waitUntil(() => answers.length === 2);

    answers[0]?.reject(new Error('claude is missing'));
    await first;
    answers[1]?.resolve(started(GITHUB, 1));
    await second;

    expect(session.status.value).toBeNull();
  });

  it('stops the program and stops listening to the terminals when its screen goes', async () => {
    const { session, devaim, island } = await setUpSession({ startTerminal: () => Promise.resolve(started(CLAUDE, 1)) });
    await session.run('claude-login');
    const whileShown = { data: devaim.countListeners('terminalData'), exits: devaim.countListeners('terminalExit') };

    island.unmount();
    await nextTick();

    expect({
      whileShown,
      afterwards: { data: devaim.countListeners('terminalData'), exits: devaim.countListeners('terminalExit') },
      stops: devaim.stopTerminal.mock.calls,
    }).toEqual({ whileShown: { data: 1, exits: 1 }, afterwards: { data: 0, exits: 0 }, stops: [[CLAUDE]] });
  });

  it('stops a program that started after its screen went', async () => {
    const { call: startTerminal, answers } = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
    const { session, devaim, island } = await setUpSession({ startTerminal });
    const running = session.run('claude-login');
    await vi.waitUntil(() => answers.length === 1);

    island.unmount();
    await nextTick();
    answers[0]?.resolve(started(CLAUDE, 1));
    await running;

    expect(devaim.stopTerminal.mock.calls).toEqual([[CLAUDE]]);
  });

  it('starts nothing when its screen goes while the program of the last kind stops', async () => {
    const { call: stopTerminal, answers: stops } = answerWhenTold<[string], undefined>();
    const { session, devaim, island } = await setUpSession({ startTerminal: () => Promise.resolve(started(CLAUDE, 1)), stopTerminal });
    await session.run('claude-login');
    const running = session.run('gh-login');
    await vi.waitUntil(() => stops.length === 1);

    island.unmount();
    await nextTick();
    stops[0]?.resolve(undefined);
    await running;

    expect(devaim.startTerminal.mock.calls.map(([request]) => request.kind)).toEqual(['claude-login']);
  });

  it('stops nothing when its screen goes after the program ended', async () => {
    const { session, devaim, island } = await setUpSession({ startTerminal: () => Promise.resolve(started(CLAUDE, 1)) });
    await session.run('claude-login');
    sendExit(devaim, CLAUDE, 1, 0);

    island.unmount();
    await nextTick();

    expect(devaim.stopTerminal).not.toHaveBeenCalled();
  });

  it('writes to the screen the session shows at the time, such as a new screen of the same kind', async () => {
    const { session, devaim, screenRef } = await setUpSession({ startTerminal: () => Promise.resolve(started(CLAUDE, 1)) });
    await session.run('claude-login');
    const next = createFakeScreen();

    screenRef.value = next.screen;
    sendOutput(devaim, CLAUDE, 1, 'again');

    expect(next.steps).toEqual(['write again']);
  });
});
