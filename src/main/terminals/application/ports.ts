import type { TerminalLaunch } from '#main/agents/application/agent-launch.ts';

export interface TerminalSessions {
  start(
    sessionId: string,
    launch: TerminalLaunch & { cols: number; rows: number },
    handlers: {
      onData(launchId: number, data: string): void;
      onExit(launchId: number, exit: { exitCode: number; isStoppedByDevaim: boolean }): void;
    },
  ): { launchId: number; replay: string };
  attach(sessionId: string, cols: number, rows: number): { launchId: number; replay: string };
  isRunning(sessionId: string): boolean;
  // The ids of the sessions that run, whose id starts with the prefix, in the order they started.
  listRunning(prefix: string): string[];
  write(sessionId: string, data: string): boolean;
  resize(sessionId: string, cols: number, rows: number): void;
  stop(sessionId: string): Promise<void>;
  stopWithPrefix(prefix: string): Promise<void>;
}
