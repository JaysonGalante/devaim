import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { buildSessionId } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { devaim } from './api.ts';
import { buildButton, h, setChildren } from './dom.ts';
import { findControlOutside } from './focus-order.ts';
import { formatError } from './format.ts';
import type { ShowOptions } from './panel.ts';
import { buildTerminalTheme, followTerminalTheme } from './terminal-theme.ts';

const MINIMUM_TEXT_CONTRAST = 4.5;

type PendingEvent = { launchId: number; data: string } | { launchId: number; exitCode: number };

export interface TerminalPanel {
  element: HTMLElement;
  onShow(options?: ShowOptions): void;
  start(): Promise<void>;
  restart(): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
  isRunning(): boolean;
  hasStartFailed(): boolean;
  onExit(listener: (exitCode: number) => void): void;
}

const panelsBySessionId = new Map<
  string,
  { receiveData(launchId: number, data: string): void; receiveExit(launchId: number, exitCode: number): void }
>();
let isFeedStarted = false;

export function createTerminalPanel({
  projectId,
  kind,
  findPreviousControl,
}: {
  projectId: string | null;
  kind: string;
  findPreviousControl?: () => HTMLElement | undefined;
}): TerminalPanel {
  startTerminalFeed();
  const sessionId = buildSessionId(projectId, kind);
  const screen = h('div', { class: 'terminal-screen', role: 'region', 'aria-label': text('shared.terminal.outputLabel') });
  const statusBar = h('div', { class: 'terminal-status', role: 'status', hidden: true });
  const leaveHint = h('p', { id: `terminal-hint-${sessionId}`, class: 'terminal-hint' }, text('shared.terminal.leaveHint'));
  const element = h('div', { class: 'terminal-panel' }, screen, leaveHint, statusBar);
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
  const stopFollowingTheme = followTerminalTheme(terminal);
  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  const pendingEvents: PendingEvent[] = [];
  let isOpened = false;
  let isStarting = false;
  let hasStartFailed = false;
  let currentLaunchId: number | null = null;
  let exitListener: ((exitCode: number) => void) | null = null;

  terminal.attachCustomKeyEventHandler(leaveOnControlTab);
  terminal.onData((data) => {
    if (currentLaunchId !== null) devaim.writeTerminal(sessionId, data);
  });
  terminal.onResize(({ cols, rows }) => {
    if (currentLaunchId !== null) devaim.resizeTerminal(sessionId, cols, rows);
  });
  new ResizeObserver(fit).observe(screen);
  panelsBySessionId.set(sessionId, { receiveData, receiveExit });

  return {
    element,
    onShow,
    start,
    restart,
    stop,
    dispose,
    isRunning: () => currentLaunchId !== null,
    hasStartFailed: () => hasStartFailed,
    onExit: (listener) => {
      exitListener = listener;
    },
  };

  function onShow({ isFocusKept = false }: ShowOptions = {}): void {
    if (!isOpened) {
      terminal.open(screen);
      terminal.textarea?.setAttribute('aria-describedby', leaveHint.id);
      isOpened = true;
    }
    fit();
    if (!isFocusKept) terminal.focus();
  }

  function fit(): void {
    if (isOpened && screen.clientWidth > 0 && screen.clientHeight > 0) fitAddon.fit();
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

  async function start(): Promise<void> {
    statusBar.hidden = true;
    hasStartFailed = false;
    isStarting = true;
    try {
      const result = await devaim.startTerminal({ projectId, kind, cols: terminal.cols, rows: terminal.rows });
      currentLaunchId = result.launchId;
      if (result.replay) terminal.write(result.replay);
    } catch (error) {
      hasStartFailed = true;
      showStatus(text('shared.terminal.startFailed', { error: formatError(error) }));
    } finally {
      isStarting = false;
      for (const event of pendingEvents.splice(0)) {
        if ('exitCode' in event) receiveExit(event.launchId, event.exitCode);
        else receiveData(event.launchId, event.data);
      }
    }
  }

  async function restart(): Promise<void> {
    await stop();
    terminal.reset();
    await start();
  }

  async function stop(): Promise<void> {
    hasStartFailed = false;
    if (currentLaunchId === null) return;
    currentLaunchId = null;
    await devaim.stopTerminal(sessionId);
  }

  async function dispose(): Promise<void> {
    await stop();
    stopFollowingTheme();
    terminal.dispose();
    panelsBySessionId.delete(sessionId);
  }

  function receiveData(launchId: number, data: string): void {
    if (isStarting) pendingEvents.push({ launchId, data });
    else if (launchId === currentLaunchId) terminal.write(data);
  }

  function receiveExit(launchId: number, exitCode: number): void {
    if (isStarting) {
      pendingEvents.push({ launchId, exitCode });
      return;
    }
    if (launchId !== currentLaunchId) return;
    currentLaunchId = null;
    showStatus(text('shared.terminal.exited', { code: exitCode }));
    exitListener?.(exitCode);
  }

  function showStatus(message: Text | string): void {
    setChildren(
      statusBar,
      h('span', {}, message),
      buildButton(text('shared.terminal.restart'), () => restart()),
    );
    statusBar.hidden = false;
  }
}

function startTerminalFeed(): void {
  if (isFeedStarted) return;
  isFeedStarted = true;
  devaim.onTerminalData(({ sessionId, launchId, data }) => panelsBySessionId.get(sessionId)?.receiveData(launchId, data));
  devaim.onTerminalExit(({ sessionId, launchId, exitCode }) => panelsBySessionId.get(sessionId)?.receiveExit(launchId, exitCode));
}
