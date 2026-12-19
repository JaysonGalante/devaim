import { type Ref, inject, nextTick, onScopeDispose, shallowRef } from 'vue';
import { buildSessionId } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { TERMINAL_GATEWAY, type TerminalGateway } from './ports.ts';

// What a session asks of the screen that shows it, as TerminalView's handle gives it.
export interface SessionScreen {
  write(data: string): void;
  reset(): void;
  focus(): void;
  readSize(): { cols: number; rows: number } | null;
}

export interface TerminalSession {
  // The kind of the program the screen shows, such as 'claude-login', or null until the first run.
  readonly kind: Readonly<Ref<string | null>>;
  // How the program ended, or why it could not start, for the bar of the screen. Null while it starts and runs.
  readonly status: Readonly<Ref<Text | null>>;
  // Runs a program of the window from the start, in a screen drawn for its kind: the program of another kind stops
  // first, and the program of the same kind starts again. show runs once the session is the program's, before its
  // screen is drawn, such as to show the steps the user follows. The screen takes the keyboard focus.
  readonly run: (kind: string, show?: () => void) => Promise<void>;
  // Stops the program, clears the screen and starts the program again, as Restart does.
  readonly restart: () => Promise<void>;
  // What the user types, and the new size of the screen, which reach the program while it runs.
  readonly input: (data: string) => void;
  readonly resize: (size: { cols: number; rows: number }) => void;
}

type PendingEvent = { launchId: number; data: string } | { launchId: number; exitCode: number };

// The terminal session of the main process that a screen of the window shows, for a program of the window rather than
// of a project, such as a sign-in under the cards of Settings → Accounts. The screen shows the output of the launch it
// started only: what an earlier launch prints, or a launch of the same session started elsewhere, is not shown. What
// the session sends while the start is still answered waits until it is. onExit reports each end of the program the
// screen shows, with its kind and exit code. When its screen goes, the program stops, even one still starting.
export function useTerminalSession(
  screen: Readonly<Ref<SessionScreen | null>>,
  { onExit }: { onExit: (kind: string, exitCode: number) => void },
): TerminalSession {
  const terminals = injectTerminals();
  const kind = shallowRef<string | null>(null);
  const status = shallowRef<Text | null>(null);
  let sessionId: string | null = null;
  let launchId: number | null = null;
  // Each start, so that only the last one shows its launch, and a start of another kind stops its program.
  let starts = 0;
  let isStarting = false;
  let isDisposed = false;
  const pendingEvents: PendingEvent[] = [];

  onScopeDispose(
    terminals.onTerminalData((event) => {
      if (event.sessionId === sessionId) receiveData(event.launchId, event.data);
    }),
  );
  onScopeDispose(
    terminals.onTerminalExit((event) => {
      if (event.sessionId === sessionId) receiveExit(event.launchId, event.exitCode);
    }),
  );
  onScopeDispose(() => {
    isDisposed = true;
    void stop();
  });

  return { kind, status, run, restart, input, resize };

  async function run(next: string, show?: () => void): Promise<void> {
    if (kind.value !== next) {
      await stop();
      kind.value = next;
      sessionId = buildSessionId(null, next);
      status.value = null;
    }
    show?.();
    // The screen of the kind is drawn on the next tick.
    await nextTick();
    screen.value?.focus();
    await restart();
  }

  async function restart(): Promise<void> {
    await stop();
    screen.value?.reset();
    await start();
  }

  async function stop(): Promise<void> {
    if (launchId === null || sessionId === null) return;
    const stopped = sessionId;
    launchId = null;
    await terminals.stopTerminal(stopped);
  }

  async function start(): Promise<void> {
    // Nothing starts once the screen went, such as during the stop of the last kind.
    if (isGone() || kind.value === null || sessionId === null) return;
    const attempt = (starts += 1);
    const started = sessionId;
    status.value = null;
    isStarting = true;
    try {
      const { cols, rows } = screen.value?.readSize() ?? { cols: 80, rows: 24 };
      const result = await terminals.startTerminal({ projectId: null, kind: kind.value, cols, rows });
      if (isGone()) {
        // The screen went while the program started.
        await terminals.stopTerminal(started);
        return;
      }
      if (attempt !== starts) {
        // A start of another kind came after this one: its program is not shown, so it stops.
        if (started !== sessionId) await terminals.stopTerminal(started);
        return;
      }
      launchId = result.launchId;
      if (result.replay) screen.value?.write(result.replay);
    } catch (error) {
      if (attempt === starts) status.value = text('shared.terminal.startFailed', { error: describeError(error) });
    } finally {
      if (attempt === starts) {
        isStarting = false;
        for (const event of pendingEvents.splice(0)) {
          if ('exitCode' in event) receiveExit(event.launchId, event.exitCode);
          else receiveData(event.launchId, event.data);
        }
      }
    }
  }

  // Read through a function: the screen can go while a start is answered, which TypeScript cannot know.
  function isGone(): boolean {
    return isDisposed;
  }

  function receiveData(eventLaunchId: number, data: string): void {
    if (isStarting) pendingEvents.push({ launchId: eventLaunchId, data });
    else if (eventLaunchId === launchId) screen.value?.write(data);
  }

  function receiveExit(eventLaunchId: number, exitCode: number): void {
    if (isStarting) {
      pendingEvents.push({ launchId: eventLaunchId, exitCode });
      return;
    }
    if (eventLaunchId !== launchId || kind.value === null) return;
    launchId = null;
    status.value = text('shared.terminal.exited', { code: exitCode });
    onExit(kind.value, exitCode);
  }

  function input(data: string): void {
    if (launchId !== null && sessionId !== null) terminals.writeTerminal(sessionId, data);
  }

  function resize({ cols, rows }: { cols: number; rows: number }): void {
    if (launchId !== null && sessionId !== null) terminals.resizeTerminal(sessionId, cols, rows);
  }
}

function injectTerminals(): TerminalGateway {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  return terminals;
}
