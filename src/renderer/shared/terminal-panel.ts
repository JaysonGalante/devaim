import { startTerminal } from '#renderer/terminals/index.ts';
import { buildSessionId } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { buildButton, h, setChildren } from './dom.ts';
import { formatError } from './format.ts';
import type { ShowOptions } from './panel.ts';
import { createTerminalScreen } from './widgets/terminal-screen.ts';
import { windowData } from './window-data.ts';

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
  const terminalScreen = createTerminalScreen({ screen, hintId: leaveHint.id, findPreviousControl });
  const { terminal } = terminalScreen;
  const pendingEvents: PendingEvent[] = [];
  let isStarting = false;
  let hasStartFailed = false;
  let currentLaunchId: number | null = null;
  let exitListener: ((exitCode: number) => void) | null = null;

  terminal.onData((data) => {
    if (currentLaunchId !== null) windowData().terminals.writeTerminal(sessionId, data);
  });
  terminal.onResize(({ cols, rows }) => {
    if (currentLaunchId !== null) windowData().terminals.resizeTerminal(sessionId, cols, rows);
  });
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
    terminalScreen.open();
    terminalScreen.fit();
    if (!isFocusKept) terminal.focus();
  }

  async function start(): Promise<void> {
    statusBar.hidden = true;
    hasStartFailed = false;
    isStarting = true;
    try {
      const result = await startTerminal(windowData(), { projectId, kind, cols: terminal.cols, rows: terminal.rows });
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
    await windowData().terminals.stopTerminal(sessionId);
  }

  async function dispose(): Promise<void> {
    await stop();
    terminalScreen.dispose();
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
  windowData().terminals.onTerminalData(({ sessionId, launchId, data }) => panelsBySessionId.get(sessionId)?.receiveData(launchId, data));
  windowData().terminals.onTerminalExit(({ sessionId, launchId, exitCode }) =>
    panelsBySessionId.get(sessionId)?.receiveExit(launchId, exitCode),
  );
  isFeedStarted = true;
}
