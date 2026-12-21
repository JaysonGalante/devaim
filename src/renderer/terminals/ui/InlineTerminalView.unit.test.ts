import { screen } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, shallowRef } from 'vue';
import type { InvokeApi, TerminalStartRequest, TerminalStartResult } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { InlineTerminalHandle } from './handles.ts';
import InlineTerminalView from './InlineTerminalView.vue';

// happy-dom measures no character, so the fit addon cannot work out the columns and rows that fit the screen: this one
// fits every terminal to the size a test gives, 120 × 40 unless it changes it, as a screen of that size would.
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

const CLAUDE = 'global:claude-login';
const GITHUB = 'global:gh-login';
const CLAUDE_STEPS = text('settings.accounts.claudeSignInSteps');
const PANEL = '(the terminal panel, which the tests of TerminalView compare)';

let resizeCallbacks: Array<() => void> = [];

beforeEach(() => {
  fitSize.cols = 120;
  fitSize.rows = 40;
  resizeCallbacks = [];
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.closest('[hidden]') ? 0 : 800;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.closest('[hidden]') ? 0 : 400;
  });
  // happy-dom never reports a change of size: the tests report it, as the browser would.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resizeCallbacks.push(callback);
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
});

afterEach(() => {
  document.head.replaceChildren();
  vi.unstubAllGlobals();
});

function started(sessionId: string, launchId: number): TerminalStartResult {
  return { sessionId, launchId, replay: '' };
}

async function drawTerminal(calls: Partial<InvokeApi> = {}, { language = 'en' }: { language?: Language } = {}) {
  const devaim = createFakeDevaim({
    startTerminal: (request) => Promise.resolve(started(`global:${request.kind}`, 1)),
    stopTerminal: () => Promise.resolve(),
    writeTerminal: () => undefined,
    resizeTerminal: () => undefined,
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  const terminal = shallowRef<InlineTerminalHandle | null>(null);
  const onExit = vi.fn<(kind: string, exitCode: number) => void>();
  const { host } = await app.mountScreen(
    defineComponent(() => () => h('main', [h(InlineTerminalView, { ref: terminal, onExit })])),
    {},
  );
  return {
    devaim,
    host,
    onExit,
    run: async (kind: string, steps?: Parameters<InlineTerminalHandle['run']>[1]) => {
      if (!terminal.value) throw new Error('The terminal is not mounted.');
      await terminal.value.run(kind, steps);
    },
    // By its label: a hidden region has no accessible name.
    block: () => {
      const block = host.querySelector<HTMLElement>('[role="region"][aria-label="Terminal"]');
      if (!block) throw new Error('No terminal region.');
      return block;
    },
  };
}

// The markup of the block, with the terminal panel as a mark: TerminalView, tested against the legacy panel in its
// own tests, draws it.
function describeBlock(block: HTMLElement): Markup | null {
  const copy = block.cloneNode(true) as HTMLElement;
  for (const panel of copy.querySelectorAll('.terminal-panel')) panel.replaceChildren(PANEL);
  return describeMarkup(copy);
}

// The markup the old inline terminal (shared/inline-terminal.ts, deleted with Settings → Connectors) drew: before a
// program runs, with no steps, and while one runs, under its steps or none (null).
function describeOldBlock(steps?: string | null): Markup | null {
  const block = document.createElement('div');
  block.innerHTML =
    steps === undefined
      ? '<div class="inline-terminal-block" role="region" aria-label="Terminal" hidden=""><p class="field-hint" hidden=""></p><div class="inline-terminal"></div></div>'
      : `<div class="inline-terminal-block" role="region" aria-label="Terminal"><p class="field-hint"${steps === null ? ' hidden=""' : ''}>${steps ?? ''}</p><div class="inline-terminal"><div class="terminal-panel">${PANEL}</div></div></div>`;
  return describeMarkup(block.firstElementChild as Element);
}

describe('InlineTerminalView', () => {
  it('is hidden, with no terminal, until a program runs in it, as the old inline terminal', async () => {
    const { block, devaim } = await drawTerminal();

    expect({
      markup: describeBlock(block()),
      input: screen.queryByRole('textbox', { hidden: true }),
      starts: devaim.startTerminal.mock.calls.length,
    }).toEqual({ markup: describeOldBlock(), input: null, starts: 0 });
  });

  it('shows the steps above the terminal of the program it runs, which it starts once drawn, and gives the terminal the keyboard focus', async () => {
    const { block, devaim, run } = await drawTerminal();

    await run('claude-login', CLAUDE_STEPS);

    expect({
      markup: describeBlock(block()),
      isInputFocused: document.activeElement === screen.getByRole('textbox'),
      starts: devaim.startTerminal.mock.calls,
    }).toEqual({
      markup: describeOldBlock('Follow the steps to sign in to Claude.'),
      isInputFocused: true,
      starts: [[{ projectId: null, kind: 'claude-login', cols: 120, rows: 40 }]],
    });
  });

  it.each([
    { label: 'without them', steps: undefined },
    { label: 'with empty steps', steps: '' },
  ])('shows no steps for a program run $label, even after a program run with steps', async ({ steps }) => {
    const { block, run } = await drawTerminal();
    await run('claude-login', CLAUDE_STEPS);

    await run('ollama-serve', steps);

    expect(describeBlock(block())).toEqual(describeOldBlock(null));
  });

  it('sends the new size of its terminal to the program while it runs', async () => {
    const { devaim, run } = await drawTerminal();
    await run('claude-login', CLAUDE_STEPS);

    fitSize.cols = 100;
    fitSize.rows = 30;
    for (const callback of resizeCallbacks) callback();

    expect(devaim.resizeTerminal.mock.calls).toEqual([[CLAUDE, 100, 30]]);
  });

  it('keeps the steps of the last program until it has stopped, then shows those of the next one while it starts', async () => {
    const { call: stopTerminal, answers: stops } = answerWhenTold<[string], undefined>();
    const { call: startTerminal, answers: starts } = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
    const { block, run } = await drawTerminal({ stopTerminal, startTerminal });
    const first = run('claude-login', CLAUDE_STEPS);
    await vi.waitUntil(() => starts.length === 1);
    starts[0]?.resolve(started(CLAUDE, 1));
    await first;

    const running = run('gh-login', text('settings.accounts.githubSignInSteps'));
    await vi.waitUntil(() => stops.length === 1);
    const whileStopping = block().querySelector('p')?.textContent;
    stops[0]?.resolve(undefined);
    await vi.waitUntil(() => starts.length === 2);
    const whileStarting = block().querySelector('p')?.textContent;
    starts[1]?.resolve(started(GITHUB, 1));
    await running;

    expect({ whileStopping, whileStarting }).toEqual({
      whileStopping: 'Follow the steps to sign in to Claude.',
      whileStarting: 'Follow the steps to sign in to GitHub.',
    });
  });

  it('shows what the program prints, and sends it what the user types', async () => {
    const { devaim, run } = await drawTerminal();
    await run('claude-login', CLAUDE_STEPS);

    devaim.emit('terminalData', { sessionId: CLAUDE, launchId: 1, data: 'Login successful.' });
    await userEvent.keyboard('y');

    await vi.waitFor(() => {
      expect(screen.getByRole('region', { name: 'Terminal output' }).textContent).toContain('Login successful.');
    });
    expect(devaim.writeTerminal.mock.calls).toEqual([[CLAUDE, 'y']]);
  });

  it('says how the program ended, with Restart, reports it, and runs the program again on Restart', async () => {
    const { devaim, run, onExit } = await drawTerminal();
    await run('claude-login', CLAUDE_STEPS);

    devaim.emit('terminalExit', { sessionId: CLAUDE, launchId: 1, exitCode: 0 });
    const bar = await screen.findByRole('button', { name: 'Restart' });
    const status = screen.getByRole('status').textContent;
    await userEvent.click(bar);

    await vi.waitFor(() => {
      expect(devaim.startTerminal).toHaveBeenCalledTimes(2);
    });
    expect({ status, exits: onExit.mock.calls }).toEqual({ status: 'The process ended with code 0.', exits: [['claude-login', 0]] });
  });

  it('says why the program could not start', async () => {
    const { run } = await drawTerminal({ startTerminal: () => Promise.reject(new Error('spawn gh ENOENT')) });

    await run('gh-login');

    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Could not start: spawn gh ENOENT');
  });

  it('gives a program of another kind a terminal of its own, under its steps, once the program of the last kind stops', async () => {
    const startTerminal = vi.fn<(request: TerminalStartRequest) => Promise<TerminalStartResult>>((request) =>
      Promise.resolve(started(`global:${request.kind}`, 1)),
    );
    const { block, devaim, run, onExit } = await drawTerminal({ startTerminal });
    await run('claude-login', CLAUDE_STEPS);
    const claudeInput = screen.getByRole('textbox');

    await run('gh-login', text('settings.accounts.githubSignInSteps'));

    expect({
      isNewInput: screen.getByRole('textbox') !== claudeInput,
      isOldInputConnected: claudeInput.isConnected,
      markup: describeBlock(block()),
      stops: devaim.stopTerminal.mock.calls,
      starts: startTerminal.mock.calls.map(([request]) => request.kind),
    }).toEqual({
      isNewInput: true,
      isOldInputConnected: false,
      markup: describeOldBlock('Follow the steps to sign in to GitHub.'),
      stops: [[CLAUDE]],
      starts: ['claude-login', 'gh-login'],
    });
    devaim.emit('terminalExit', { sessionId: GITHUB, launchId: 1, exitCode: 4 });
    expect(onExit.mock.calls).toEqual([['gh-login', 4]]);
  });

  it('names its region and shows the steps in the window language', async () => {
    const { run } = await drawTerminal({}, { language: 'fr' });

    await run('claude-login', CLAUDE_STEPS);

    expect({
      region: screen.getByRole('region', { name: 'Terminal' }).querySelector('p')?.textContent,
      output: screen.queryByRole('region', { name: 'Sortie du terminal' }) !== null,
    }).toEqual({ region: 'Suivez les étapes pour vous connecter à Claude.', output: true });
  });

  it('has no accessibility violation, hidden, while a program runs and once it ended', async () => {
    const { devaim, run } = await drawTerminal();
    const hidden = await listAxeViolations(document.body);
    await run('claude-login', CLAUDE_STEPS);
    const running = await listAxeViolations(document.body);

    devaim.emit('terminalExit', { sessionId: CLAUDE, launchId: 1, exitCode: 1 });
    await screen.findByRole('button', { name: 'Restart' });

    expect({ hidden, running, ended: await listAxeViolations(document.body) }).toEqual({ hidden: [], running: [], ended: [] });
  });
});
