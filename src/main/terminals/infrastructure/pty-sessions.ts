import { setTimeout } from 'node:timers/promises';
import pty from 'node-pty';
import type { TerminalSessions } from '../application/ports.ts';
import { isProcessGroupRunning, killProcessGroups, listProcessGroupIds } from './terminal-processes.ts';

const MAX_REPLAY_CHARACTERS = 512 * 1024;
export const HANGUP_GRACE_MS = 1_500;
const END_POLL_MS = 20;

interface Session {
  launchId: number;
  output: string;
  process: pty.IPty;
  isStoppedByDevaim: boolean;
}

export function createPtySessions(): TerminalSessions & { close(): Promise<void> } {
  const sessions = new Map<string, Session>();
  const endings = new Set<Promise<void>>();
  let nextLaunchId = 1;
  let isClosed = false;

  const stop = async (sessionId: string) => {
    const session = sessions.get(sessionId);
    if (!session) return;
    sessions.delete(sessionId);
    session.isStoppedByDevaim = true;
    const ending = endTerminal(session.process);
    endings.add(ending);
    await ending;
    endings.delete(ending);
  };
  const stopWithPrefix = async (prefix: string) => {
    await Promise.all([...sessions.keys()].filter((sessionId) => sessionId.startsWith(prefix)).map(stop));
  };

  return {
    start(sessionId, { command, args, cwd, env, cols, rows }, { onData, onExit }) {
      if (isClosed) throw new Error(`devaim is quitting: the terminal ${sessionId} does not start.`);
      const session: Session = {
        launchId: nextLaunchId++,
        output: '',
        process: pty.spawn(command, args, {
          name: 'xterm-256color',
          cols,
          rows,
          cwd,
          env: { ...process.env, ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'devaim' } as Record<string, string>,
        }),
        isStoppedByDevaim: false,
      };
      sessions.set(sessionId, session);
      session.process.onData((data) => {
        session.output = (session.output + data).slice(-MAX_REPLAY_CHARACTERS);
        onData(session.launchId, data);
      });
      session.process.onExit(({ exitCode }) => {
        if (sessions.get(sessionId) === session) sessions.delete(sessionId);
        onExit(session.launchId, { exitCode, isStoppedByDevaim: session.isStoppedByDevaim });
      });
      return { launchId: session.launchId, replay: '' };
    },

    attach(sessionId, cols, rows) {
      const session = sessions.get(sessionId);
      if (!session) throw new Error(`No terminal session ${sessionId}.`);
      session.process.resize(cols, rows);
      return { launchId: session.launchId, replay: session.output };
    },

    isRunning: (sessionId) => sessions.has(sessionId),

    write(sessionId, data) {
      const session = sessions.get(sessionId);
      session?.process.write(data);
      return Boolean(session);
    },

    resize(sessionId, cols, rows) {
      if (cols > 0 && rows > 0) sessions.get(sessionId)?.process.resize(cols, rows);
    },

    stop,
    stopWithPrefix,

    async close() {
      isClosed = true;
      await Promise.all([stopWithPrefix(''), ...endings]);
    },
  };
}

async function endTerminal(terminal: pty.IPty) {
  let hasExited = false;
  terminal.onExit(() => (hasExited = true));
  const groupIds = await listProcessGroupIds(terminal.pid);
  terminal.kill();
  const graceEndsAt = performance.now() + HANGUP_GRACE_MS;
  while (!hasExited || groupIds.some(isProcessGroupRunning)) {
    if (performance.now() >= graceEndsAt) {
      killProcessGroups(groupIds);
      return;
    }
    await setTimeout(END_POLL_MS);
  }
}
