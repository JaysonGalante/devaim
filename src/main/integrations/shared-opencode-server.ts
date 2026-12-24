import type { OpencodeServerApi, OpencodeServerSession } from './opencode-server.ts';

export interface OpencodeServerLease {
  api: OpencodeServerApi;
  release(): void;
}

// A server that several calls use at the same time. Each call holds a lease.
export interface SharedOpencodeServer {
  // Settles once the server has ended, or could not start.
  ended: Promise<void>;
  lease(): Promise<OpencodeServerLease>;
  // Ends the server after its last lease. A lease already given still works until its release.
  retire(): void;
  stop(): Promise<void>;
}

export function createSharedOpencodeServer(
  session: Promise<OpencodeServerSession>,
  { idleMs, onIdle }: { idleMs: number; onIdle(): void },
): SharedOpencodeServer {
  const ended = session.then(
    ({ exited }) => exited,
    () => {},
  );
  let leaseCount = 0;
  let isRetired = false;
  let idleTimer: NodeJS.Timeout | undefined;

  const stop = () =>
    session.then(
      (started) => started.close(),
      () => {},
    );
  const handleLastRelease = () => {
    if (isRetired) void stop();
    else idleTimer = setTimeout(onIdle, idleMs).unref();
  };
  const createRelease = () => {
    let isReleased = false;
    return () => {
      if (isReleased) return;
      isReleased = true;
      leaseCount -= 1;
      if (leaseCount === 0) handleLastRelease();
    };
  };

  return {
    ended,
    stop,

    async lease() {
      clearTimeout(idleTimer);
      leaseCount += 1;
      const { api } = await session;
      return { api, release: createRelease() };
    },

    retire() {
      clearTimeout(idleTimer);
      isRetired = true;
      if (leaseCount === 0) void stop();
    },
  };
}
