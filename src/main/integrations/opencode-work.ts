import type { OpenCodeEvent } from '@opencode/client';
import { waitAtMost } from '#main/shared/infrastructure/wait-at-most.ts';

// The events of OpenCode that tell when a session starts to work, and when it stops.
export const WORK_EVENT_TYPES = [
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  // A session deleted while it works sends no other end.
  'session.deleted',
] as const satisfies ReadonlyArray<OpenCodeEvent['type']>;

export interface WorkEvent {
  type: (typeof WORK_EVENT_TYPES)[number];
  data: { sessionID: string };
}

export interface WorkFollower {
  follow(event: WorkEvent): void;
  // Whether the agent works, as devaim was last told.
  isWorking(): boolean;
  listWorkingSessions(): string[];
  // Tells no stop before this ends, such as while devaim starts again an agent that has just stopped.
  bridge(restart: () => Promise<void>): Promise<void>;
  // Sends something that has the session work, and resolves once it is sent. The agent works from now on, although OpenCode tells it
  // a little later.
  start(sessionId: string, send: () => Promise<unknown>): Promise<void>;
  // OpenCode is about to start the session by itself, such as an agent that reads the answer of its sub-agent.
  expectStart(sessionId: string): void;
  // An approved child result keeps the agent working while its next turn starts.
  expectImplementationStart(sessionId: string): void;
  // Resolves once the session starts to work, or after a while when it does not.
  waitForStart(sessionId: string): Promise<void>;
}

// What follows a stop comes with it, such as the answer of a sub-agent that starts its agent again.
const PAUSE_MS = 200;
// OpenCode can send its events late, such as while it loads its models.
const START_TIMEOUT_MS = 5_000;

// Tells when an agent starts to work, and when it stops. Its sub-agents have sessions of their own, which work on while the
// session of the agent waits for them: the agent works as long as one session does.
export function createWorkFollower(onChange: (isWorking: boolean) => void): WorkFollower {
  const workingSessions = new Set<string>();
  let isWorking = false;
  let pause: NodeJS.Timeout | undefined;
  let bridges = 0;
  // Those who wait for the start of a session. The user can send two messages at once.
  const waiting = new Set<{ sessionId: string; resolve(): void }>();
  const tell = (next: boolean) => {
    if (next === isWorking) return;
    isWorking = next;
    onChange(next);
  };

  const tellSoon = () => {
    clearTimeout(pause);
    if (workingSessions.size > 0) tell(true);
    else if (bridges === 0) pause = setTimeout(() => tell(false), PAUSE_MS);
  };

  const bridge = async (restart: () => Promise<void>) => {
    bridges += 1;
    clearTimeout(pause);
    try {
      await restart();
    } finally {
      bridges -= 1;
      tellSoon();
    }
  };
  const waitForStart = async (sessionId: string) => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const waiter = { sessionId, resolve };
    waiting.add(waiter);
    await waitAtMost(promise, START_TIMEOUT_MS);
    waiting.delete(waiter);
  };

  return {
    isWorking: () => isWorking,
    listWorkingSessions: () => [...workingSessions],
    follow,
    start,
    bridge,
    waitForStart,
    expectStart,
    expectImplementationStart,
  };

  function follow({ type, data: { sessionID } }: WorkEvent): void {
    if (type === 'session.execution.started') {
      workingSessions.add(sessionID);
      for (const { sessionId, resolve } of waiting) if (sessionId === sessionID) resolve();
    } else workingSessions.delete(sessionID);
    tellSoon();
  }

  async function start(sessionId: string, send: () => Promise<unknown>): Promise<void> {
    if (workingSessions.has(sessionId)) {
      await send();
      return;
    }
    tell(true);
    const started = waitForStart(sessionId);
    const sending = send();
    bridge(async () => {
      await sending;
      await started;
    }).catch(() => {});
    await sending;
  }

  function expectStart(sessionId: string, onPending?: () => void): void {
    if (workingSessions.has(sessionId)) return;
    onPending?.();
    void bridge(() => waitForStart(sessionId));
  }

  function expectImplementationStart(sessionId: string): void {
    expectStart(sessionId, () => tell(true));
  }
}
