import crypto from 'node:crypto';
import pty from 'node-pty';
import {
  DEVAIM_TERMINAL_OWNER_ENV,
  type ProcessOwnerMatch,
  endOwnedProcesses,
  endProcessTree,
} from '#main/shared/infrastructure/process-groups.ts';
import type { TerminalSessions } from '../application/ports.ts';

const MAX_REPLAY_CHARACTERS = 512 * 1024;

interface Session {
  launchId: number;
  output: string;
  process: pty.IPty;
  isStoppedByDevaim: boolean;
}

export function createPtySessions(): TerminalSessions & { close(): Promise<void> } {
  const instanceId = crypto.randomUUID();
  const sessions = new Map<string, Session>();
  const endingsBySession = new Map<string, Set<Promise<void>>>();
  const exitedLeaderIds = new Map<string, Set<number>>();
  const knownSessionIds = new Set<string>();
  let nextLaunchId = 1;
  let isClosed = false;

  const trackEnding = (sessionId: string, ending: Promise<void>) => {
    let set = endingsBySession.get(sessionId);
    if (!set) {
      set = new Set();
      endingsBySession.set(sessionId, set);
    }
    set.add(ending);
    ending.finally(() => {
      set.delete(ending);
      if (set.size === 0) endingsBySession.delete(sessionId);
    });
    return ending;
  };

  const stop = async (sessionId: string) => {
    const inFlight = [...(endingsBySession.get(sessionId) ?? [])];
    const session = sessions.get(sessionId);
    const ownerMatch: ProcessOwnerMatch = { value: `${instanceId}:${sessionId}`, isExact: true };
    const work = (async () => {
      if (session) {
        sessions.delete(sessionId);
        session.isStoppedByDevaim = true;
        await endTerminal(session.process, ownerMatch);
      }
      if (inFlight.length > 0) await Promise.all(inFlight);
      const leaderIds = takeExitedLeaderIds((id) => id === sessionId);
      if (leaderIds.length > 0 || knownSessionIds.has(sessionId)) {
        await endOwnedProcesses({ exitedLeaderIds: leaderIds, ownerMatch });
      }
    })();
    await trackEnding(sessionId, work);
    if (!sessions.has(sessionId) && !endingsBySession.has(sessionId)) knownSessionIds.delete(sessionId);
  };

  const stopWithPrefix = async (prefix: string) => {
    const activeIds = listRunning(prefix);
    const inFlight = [...endingsBySession.entries()]
      .filter(([sessionId]) => sessionId.startsWith(prefix))
      .flatMap(([, promises]) => [...promises]);
    await Promise.all([...activeIds.map(stop), ...inFlight]);
    const matchingKnown = [...knownSessionIds].filter((sessionId) => sessionId.startsWith(prefix));
    const leaderIds = takeExitedLeaderIds((sessionId) => sessionId.startsWith(prefix));
    if (leaderIds.length > 0 || matchingKnown.length > 0) {
      await endOwnedProcesses({
        exitedLeaderIds: leaderIds,
        ownerMatch: { value: `${instanceId}:${prefix}`, isExact: false },
      });
      for (const sessionId of matchingKnown) {
        if (!sessions.has(sessionId) && !endingsBySession.has(sessionId)) knownSessionIds.delete(sessionId);
      }
    }
  };

  function listRunning(prefix: string): string[] {
    return [...sessions.keys()].filter((sessionId) => sessionId.startsWith(prefix));
  }

  function takeExitedLeaderIds(predicate: (sessionId: string) => boolean): number[] {
    const collected: number[] = [];
    for (const [sessionId, ids] of exitedLeaderIds) {
      if (!predicate(sessionId)) continue;
      collected.push(...ids);
      exitedLeaderIds.delete(sessionId);
    }
    return collected;
  }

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
          env: {
            ...process.env,
            ...env,
            [DEVAIM_TERMINAL_OWNER_ENV]: `${instanceId}:${sessionId}`,
            TERM: 'xterm-256color',
            COLORTERM: 'truecolor',
            TERM_PROGRAM: 'devaim',
          } as Record<string, string>,
        }),
        isStoppedByDevaim: false,
      };
      sessions.set(sessionId, session);
      knownSessionIds.add(sessionId);
      session.process.onData((data) => {
        session.output = (session.output + data).slice(-MAX_REPLAY_CHARACTERS);
        onData(session.launchId, data);
      });
      session.process.onExit(({ exitCode }) => {
        if (sessions.get(sessionId) === session) sessions.delete(sessionId);
        if (!session.isStoppedByDevaim) {
          let ids = exitedLeaderIds.get(sessionId);
          if (!ids) {
            ids = new Set();
            exitedLeaderIds.set(sessionId, ids);
          }
          ids.add(session.process.pid);
        }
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

    listRunning,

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
      await stopWithPrefix('');
    },
  };
}

async function endTerminal(terminal: pty.IPty, ownerMatch: ProcessOwnerMatch) {
  let hasExited = false;
  terminal.onExit(() => (hasExited = true));
  await endProcessTree({ leaderId: terminal.pid, sendStopSignal: () => terminal.kill(), hasExited: () => hasExited, ownerMatch });
}
