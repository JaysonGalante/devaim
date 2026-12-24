import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { findControlOutside } from './focus-order.ts';
import type { FocusableControl } from './handles.ts';
import { buildTerminalTheme, followTerminalTheme } from './terminal-theme.ts';

// xterm lightens or darkens a color that a program chose when it would read below this contrast on its background.
const MINIMUM_TEXT_CONTRAST = 4.5;

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface TerminalScreen {
  terminal: Terminal;
  open(): void;
  fit(): void;
  dispose(): void;
}

// The xterm terminal of the window, in the colors of the theme, drawn in its screen element. It opens the first time
// the screen has a size, as a terminal opened in a hidden screen measures no character, or when open() is called, and
// then fits its columns and rows to the screen each time the screen changes size. Tab is a key of the terminal:
// Ctrl+Tab leaves it for the next control and Ctrl+Shift+Tab for the previous one. The hint describes its input.
export function createTerminalScreen({
  screen,
  hintId,
  findPreviousControl,
}: {
  screen: HTMLElement;
  hintId: string;
  findPreviousControl?: () => FocusableControl | undefined;
}): TerminalScreen {
  const terminal = new Terminal({
    fontFamily: '"SF Mono", Menlo, Monaco, monospace',
    fontSize: 12,
    lineHeight: 1.15,
    cursorBlink: true,
    scrollback: 10000,
    macOptionIsMeta: true,
    minimumContrastRatio: MINIMUM_TEXT_CONTRAST,
    theme: buildTerminalTheme(),
  });
  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  terminal.attachCustomKeyEventHandler(leaveOnControlTab);
  const stopFollowingTheme = followTerminalTheme(terminal);
  const resizeObserver = new ResizeObserver(fit);
  resizeObserver.observe(screen);
  let isOpened = false;

  return { terminal, open, fit, dispose };

  function open(): void {
    if (isOpened) return;
    terminal.open(screen);
    terminal.textarea?.setAttribute('aria-describedby', hintId);
    isOpened = true;
  }

  function fit(): void {
    if (screen.clientWidth === 0 || screen.clientHeight === 0) return;
    open();
    fitAddon.fit();
  }

  function dispose(): void {
    resizeObserver.disconnect();
    stopFollowingTheme();
    terminal.dispose();
  }

  function leaveOnControlTab(event: KeyboardEvent): boolean {
    if (event.key !== 'Tab' || !event.ctrlKey || event.altKey || event.metaKey) return true;
    if (event.type === 'keydown') {
      event.preventDefault();
      const control = event.shiftKey
        ? (findPreviousControl?.() ?? findControlOutside(screen, 'previous'))
        : findControlOutside(screen, 'next');
      control?.focus({ focusVisible: true });
    }
    return false;
  }
}
