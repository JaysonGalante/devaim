import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import type { TerminalViewHandle } from './handles.ts';
import TerminalView from './TerminalView.vue';

// happy-dom measures no character, so the fit addon cannot work out the columns and rows that fit the screen: this one
// fits every terminal to 120 × 40, as a screen of that size would, unless a test changes it.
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
    proposeDimensions(): { cols: number; rows: number } {
      return { ...fitSize };
    }
    dispose(): void {}
  },
}));

const screenSize = { width: 800, height: 400 };
let resizeCallbacks: Array<() => void> = [];
let sightCallbacks: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];

beforeEach(() => {
  screenSize.width = 800;
  screenSize.height = 400;
  resizeCallbacks = [];
  sightCallbacks = [];
  Object.assign(fitSize, { cols: 120, rows: 40 });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => screenSize.width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => screenSize.height);
  // happy-dom never reports a change of size: the tests report it, as the browser would.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
        resizeCallbacks.push(callback);
      }
      observe(): void {}
      disconnect(): void {
        resizeCallbacks = resizeCallbacks.filter((callback) => callback !== this.callback);
      }
    },
  );
  // Nor whether an element is in sight. xterm asks for it too.
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly callback: (typeof sightCallbacks)[number];
      constructor(callback: (typeof sightCallbacks)[number]) {
        this.callback = callback;
      }
      observe(): void {
        sightCallbacks.push(this.callback);
      }
      disconnect(): void {
        sightCallbacks = sightCallbacks.filter((callback) => callback !== this.callback);
      }
    },
  );
  // happy-dom does not hide [hidden] elements, as browsers do: Ctrl+Tab would reach the Restart button of the closed
  // status bar, and axe would check it.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
});

afterEach(() => {
  document.head.replaceChildren();
  vi.unstubAllGlobals();
});

describe('TerminalView', () => {
  it('is a region named in the window language, whose input the hint on leaving it describes', () => {
    renderTerminal({ language: 'fr' });

    const input = screen.getByRole('textbox');
    expect({
      region: screen.getByRole('region', { name: 'Sortie du terminal' }).contains(input),
      description: document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent,
    }).toEqual({ region: true, description: 'Appuyez sur Ctrl+Tab ou Ctrl+Maj+Tab pour sortir du terminal.' });
  });

  it('shows what the program writes, and nothing once reset', async () => {
    const { terminal, output } = renderTerminal();

    terminal().write('hello \x1b[31mred\x1b[0m\r\nsecond line');
    await vi.waitFor(() => {
      expect(output().textContent).toContain('second line');
    });
    const written = output().textContent;
    terminal().reset();

    await vi.waitFor(() => {
      expect({ written: written.includes('hello red'), afterReset: output().textContent.includes('hello') }).toEqual({
        written: true,
        afterReset: false,
      });
    });
  });

  it('reports what the user types, key by key', async () => {
    const { terminal, onInput } = renderTerminal();
    terminal().focus();

    await userEvent.keyboard('ls{Enter}');

    expect(onInput.mock.calls).toEqual([['l'], ['s'], ['\r']]);
  });

  it('takes the focus when asked', () => {
    const { terminal } = renderTerminal();

    terminal().focus();

    expect(document.activeElement).toBe(screen.getByRole('textbox'));
  });

  it('takes the focus as soon as its screen is shown for the first time, before the browser reports its size', () => {
    Object.assign(screenSize, { width: 0, height: 0 });
    const { terminal } = renderTerminal();
    const whileHidden = screen.queryByRole('textbox');
    Object.assign(screenSize, { width: 800, height: 400 });

    terminal().focus();

    expect({ whileHidden, focused: document.activeElement }).toEqual({ whileHidden: null, focused: screen.getByRole('textbox') });
  });

  it('takes a new size only once it is in sight again, but tells a program that starts meanwhile the size it will have', async () => {
    const { terminal, onResize } = renderTerminal();
    const tellSight = (isIntersecting: boolean) => {
      for (const tell of sightCallbacks) tell([{ isIntersecting }]);
    };
    const resizes = onResize.mock.calls.length;
    tellSight(false);
    Object.assign(fitSize, { cols: 90, rows: 20 });

    // The tab shows: the browser reports the size first, then that the terminal is in sight.
    for (const report of resizeCallbacks) report();
    terminal().focus();
    const beforeSight = { size: terminal().readSize(), resizes: onResize.mock.calls.length - resizes };
    tellSight(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({ beforeSight, resizes: onResize.mock.calls.slice(resizes) }).toEqual({
      beforeSight: { size: { cols: 90, rows: 20 }, resizes: 0 },
      resizes: [[{ cols: 90, rows: 20 }]],
    });
  });

  it('keeps its size while its screen has none, as in a hidden tab', () => {
    const { terminal } = renderTerminal();
    for (const tell of sightCallbacks) tell([{ isIntersecting: false }]);
    Object.assign(screenSize, { width: 0, height: 0 });
    Object.assign(fitSize, { cols: 2, rows: 1 });

    expect(terminal().readSize()).toEqual({ cols: 120, rows: 40 });
  });

  it('tells whether the focus is in its terminal or in its bar', () => {
    const { terminal } = renderTerminal({ status: 'The process ended with code 1.' });
    const answers = [terminal().hasFocus()];

    terminal().focus();
    answers.push(terminal().hasFocus());
    screen.getByRole('button', { name: 'Restart' }).focus();
    answers.push(terminal().hasFocus());
    screen.getByRole('button', { name: 'After' }).focus();
    answers.push(terminal().hasFocus());

    expect(answers).toEqual([false, true, true, false]);
  });

  // fireEvent, not userEvent: userEvent moves the focus on any Tab itself, where a browser does nothing on Ctrl+Tab.
  it('leaves for the next control on Ctrl+Tab and the previous one on Ctrl+Shift+Tab, as Tab belongs to the program', async () => {
    const view = renderTerminal();
    const focused: Array<string | null | undefined> = [];

    for (const shiftKey of [false, true]) {
      view.terminal().focus();
      await fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey });
      focused.push(document.activeElement?.textContent);
    }

    expect({ focused, typed: view.onInput.mock.calls }).toEqual({ focused: ['After', 'Before'], typed: [] });
  });

  it('leaves on Ctrl+Shift+Tab for the control that its screen gives, else for the previous one', async () => {
    const button = document.createElement('button');
    const controls = [button, undefined];
    const view = renderTerminal({ findPreviousControl: () => controls.shift() });
    document.body.append(button);
    const focused: unknown[] = [];

    for (let press = 0; press < 2; press += 1) {
      view.terminal().focus();
      await fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey: true });
      focused.push(document.activeElement === button ? 'the control given' : document.activeElement?.textContent);
    }
    button.remove();

    expect(focused).toEqual(['the control given', 'Before']);
  });

  it('draws itself and reports its size once its screen has one, as when its tab is shown', () => {
    screenSize.width = 0;
    screenSize.height = 0;
    const { terminal, onResize } = renderTerminal();
    const before = { input: screen.queryByRole('textbox'), size: terminal().readSize(), resizes: onResize.mock.calls.length };

    screenSize.width = 800;
    screenSize.height = 400;
    for (const callback of resizeCallbacks) callback();

    expect({ before, input: !!screen.getByRole('textbox'), size: terminal().readSize(), resizes: onResize.mock.calls }).toEqual({
      before: { input: null, size: { cols: 80, rows: 24 }, resizes: 0 },
      input: true,
      size: { cols: 120, rows: 40 },
      resizes: [[{ cols: 120, rows: 40 }]],
    });
  });

  it('gives the size that its screen has now, such as when it was hidden while the window changed size', () => {
    screenSize.width = 0;
    screenSize.height = 0;
    const { terminal } = renderTerminal();
    const whileHidden = terminal().readSize();

    screenSize.width = 800;
    screenSize.height = 400;

    expect({ whileHidden, onceShown: terminal().readSize() }).toEqual({
      whileHidden: { cols: 80, rows: 24 },
      onceShown: { cols: 120, rows: 40 },
    });
  });

  it('shows no status bar while its program runs, and keeps its empty live region in the page', () => {
    renderTerminal();

    expect({ status: screen.getByRole('status').textContent, restart: screen.queryByRole('button', { name: 'Restart' }) }).toEqual({
      status: '',
      restart: null,
    });
  });

  it('tells the status of its program in its live region and its bar, with a Restart button that asks for a restart', async () => {
    const view = renderTerminal();

    await view.rerender({ status: text('shared.terminal.exited', { code: 1 }) });
    await userEvent.click(screen.getByRole('button', { name: 'Restart' }));

    const restart = screen.getByRole('button', { name: 'Restart' });
    expect({
      status: screen.getByRole('status').textContent,
      bar: restart.parentElement?.textContent,
      barHidden: restart.parentElement?.hidden,
      restarts: view.onRestart.mock.calls.length,
    }).toEqual({
      status: 'The process ended with code 1.',
      bar: 'The process ended with code 1.Restart',
      barHidden: false,
      restarts: 1,
    });
  });

  it('gives the focus to the terminal when its bar hides while holding it, as once Restart is pressed', async () => {
    const view = renderTerminal({ status: text('shared.terminal.exited', { code: 1 }) });
    await userEvent.click(screen.getByRole('button', { name: 'Restart' }));

    await view.rerender({ status: null });

    expect(document.activeElement).toBe(screen.getByRole('textbox'));
  });

  it('stops following the color scheme, and watching its size and its sight, once removed', () => {
    const listeners = new Set<unknown>();
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      query === '(prefers-color-scheme: dark)'
        ? ({
            matches: false,
            media: query,
            addEventListener: (_type: string, listener: unknown) => listeners.add(listener),
            removeEventListener: (_type: string, listener: unknown) => listeners.delete(listener),
          } as unknown as MediaQueryList)
        : matchMedia(query),
    );
    const view = renderTerminal();
    const watching = { colorScheme: listeners.size, size: resizeCallbacks.length, sight: sightCallbacks.length };

    view.unmount();

    expect({ watching, colorScheme: listeners.size, size: resizeCallbacks.length, sight: sightCallbacks.length }).toEqual({
      // xterm watches its sight too.
      watching: { colorScheme: 1, size: 1, sight: 2 },
      colorScheme: 0,
      size: 0,
      sight: 0,
    });
  });

  it('has no accessibility violation, with its status bar shown or not', async () => {
    const view = renderTerminal();
    const running = await listAxeViolations(document.body);

    await view.rerender({ status: text('shared.terminal.exited', { code: 0 }) });

    expect({ running, stopped: await listAxeViolations(document.body) }).toEqual({ running: [], stopped: [] });
  });
});

function renderTerminal({
  status = null,
  language = 'en',
  findPreviousControl,
}: { status?: Text | string | null; language?: Language; findPreviousControl?: () => HTMLElement | undefined } = {}) {
  const terminal = ref<TerminalViewHandle | null>(null);
  const onInput = vi.fn();
  const onResize = vi.fn();
  const onRestart = vi.fn();
  const Harness = defineComponent({
    props: { status: { type: [Object, String], default: null } },
    setup: (props) => () =>
      h('main', [
        h('button', { type: 'button' }, 'Before'),
        h(TerminalView, {
          ref: terminal,
          status: props.status as Text | string | null,
          findPreviousControl,
          onInput,
          onResize,
          onRestart,
        }),
        h('button', { type: 'button' }, 'After'),
      ]),
  });
  const result = renderComponent(Harness, { props: status === null ? {} : { status } }, { language });
  return {
    ...result,
    onInput,
    onResize,
    onRestart,
    terminal: (): TerminalViewHandle => {
      if (!terminal.value) throw new Error('The terminal is not mounted.');
      return terminal.value;
    },
    output: () => screen.getByRole('region', { name: language === 'en' ? 'Terminal output' : 'Sortie du terminal' }),
  };
}
