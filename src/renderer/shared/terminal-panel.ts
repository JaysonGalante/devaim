import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { buildSessionId } from '../../shared/contract/terminals.ts';
import { devaim } from './api.ts';
import { buildButton, h, setChildren } from './dom.ts';
import { formatError } from './format.ts';
import { t } from './i18n.ts';

const TERMINAL_THEME = {
  background: '#1e1f22',
  foreground: '#dfe1e5',
  cursor: '#dfe1e5',
  selectionBackground: '#2f4f7f',
  black: '#2b2d30',
  red: '#f0726b',
  green: '#6cc37a',
  yellow: '#e6c15a',
  blue: '#5c9df5',
  magenta: '#c08cf5',
  cyan: '#4fc8c0',
  white: '#dfe1e5',
  brightBlack: '#6f737a',
  brightRed: '#ff8c85',
  brightGreen: '#86d993',
  brightYellow: '#f2d47a',
  brightBlue: '#7db3ff',
  brightMagenta: '#d3a8ff',
  brightCyan: '#73ddd5',
  brightWhite: '#ffffff',
};

type PendingEvent = { launchId: number; data: string } | { launchId: number; exitCode: number };

export interface TerminalPanel {
  element: HTMLElement;
  onShow(): void;
  start(): Promise<void>;
  restart(): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
  isRunning(): boolean;
  onExit(listener: (exitCode: number) => void): void;
}

const panelsBySessionId = new Map<
  string,
  { receiveData(launchId: number, data: string): void; receiveExit(launchId: number, exitCode: number): void }
>();
let isFeedStarted = false;

export function createTerminalPanel({ projectId, kind }: { projectId: string | null; kind: string }): TerminalPanel {
  startTerminalFeed();
  const sessionId = buildSessionId(projectId, kind);
  const screen = h('div', { class: 'terminal-screen' });
  const statusBar = h('div', { class: 'terminal-status', role: 'status', hidden: true });
  const element = h('div', { class: 'terminal-panel' }, screen, statusBar);
  const terminal = new Terminal({
    fontFamily: '"SF Mono", Menlo, Monaco, monospace',
    fontSize: 12,
    lineHeight: 1.15,
    cursorBlink: true,
    scrollback: 10000,
    macOptionIsMeta: true,
    theme: TERMINAL_THEME,
  });
  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  const pendingEvents: PendingEvent[] = [];
  let isOpened = false;
  let isStarting = false;
  let currentLaunchId: number | null = null;
  let exitListener: ((exitCode: number) => void) | null = null;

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
    onExit: (listener) => {
      exitListener = listener;
    },
  };

  function onShow(): void {
    if (!isOpened) {
      terminal.open(screen);
      isOpened = true;
    }
    fit();
    terminal.focus();
  }

  function fit(): void {
    if (isOpened && screen.clientWidth > 0 && screen.clientHeight > 0) fitAddon.fit();
  }

  async function start(): Promise<void> {
    statusBar.hidden = true;
    isStarting = true;
    try {
      const result = await devaim.startTerminal({ projectId, kind, cols: terminal.cols, rows: terminal.rows });
      currentLaunchId = result.launchId;
      if (result.replay) terminal.write(result.replay);
    } catch (error) {
      showStatus(t('Could not start: {error}', { error: formatError(error) }));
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
    if (currentLaunchId === null) return;
    currentLaunchId = null;
    await devaim.stopTerminal(sessionId);
  }

  async function dispose(): Promise<void> {
    await stop();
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
    showStatus(t('The process ended with code {code}.', { code: exitCode }));
    exitListener?.(exitCode);
  }

  function showStatus(message: string): void {
    setChildren(
      statusBar,
      h('span', {}, message),
      buildButton(t('Restart'), () => restart()),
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
