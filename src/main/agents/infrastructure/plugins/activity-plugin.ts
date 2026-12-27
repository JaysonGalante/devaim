import fs from 'node:fs';
import type { OpenCodeEvent } from '@opencode/client';
import type { AgentActivity } from '#shared/agent-activity.ts';
import type { ACTIVITY_FILE_VARIABLE } from '../../domain/agent-event.ts';

// A plugin of OpenCode that tells devaim whether an agent that it started works, such as that of a review, in the file that
// devaim made for it. OpenCode ends the turn of an agent while its sub-agents still work, so an agent works as long as any
// session of its OpenCode does.
// OpenCode runs a copy of this file, alone: it can only import Node modules, and types.

// Written again, as the file runs alone. Its type is that of the constant of devaim, so they cannot differ.
const FILE_VARIABLE: typeof ACTIVITY_FILE_VARIABLE = 'DEVAIM_ACTIVITY_FILE';

const FOLLOWED_TYPES = [
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
] as const;

type FollowedEvent = Extract<OpenCodeEvent, { type: (typeof FOLLOWED_TYPES)[number] }>;

interface AgentContext {
  event: { subscribe(options: { types: readonly string[]; signal: AbortSignal }): AsyncIterable<FollowedEvent> };
}

interface FollowedAgent {
  readonly workingSessions: Set<string>;
  // What the file says.
  isWorking: boolean;
}

export default {
  id: 'devaim.activity',
  setup({ event }: AgentContext): () => void {
    const file = process.env[FILE_VARIABLE];
    if (!file || !claimFile(file)) return () => {};
    const agent = shareAgent(file);
    const subscription = new AbortController();
    const followSessions = async () => {
      for await (const followed of event.subscribe({ types: FOLLOWED_TYPES, signal: subscription.signal })) {
        try {
          followSession(agent, followed);
          tellActivity(file, agent);
        } catch {
          // The plugin goes on: the next event writes what this one could not.
        }
      }
    };
    followSessions().catch(() => {});
    return () => subscription.abort();
  },
};

// An OpenCode that the agent runs in its shell gets the same config and the same variables. The file is not for it: the
// first process that finds the file owns it, until devaim writes a new one for the next start.
function claimFile(file: string): boolean {
  try {
    const { owner } = JSON.parse(fs.readFileSync(file, 'utf8')) as AgentActivity;
    if (owner === undefined) writeActivity(file, true);
    return owner === undefined || owner === process.pid;
  } catch {
    return false;
  }
}

// OpenCode loads a copy of this module for each folder that it opens. They all follow the same agent.
function shareAgent(file: string): FollowedAgent {
  const shared = globalThis as unknown as Record<string, FollowedAgent | undefined>;
  return (shared[`devaim.activity:${file}`] ??= { workingSessions: new Set(), isWorking: true });
}

function followSession({ workingSessions }: FollowedAgent, { type, data }: FollowedEvent): void {
  if (type === 'session.execution.started') workingSessions.add(data.sessionID);
  else workingSessions.delete(data.sessionID);
}

function tellActivity(file: string, agent: FollowedAgent): void {
  const isWorking = agent.workingSessions.size > 0;
  if (isWorking === agent.isWorking) return;
  writeActivity(file, isWorking);
  agent.isWorking = isWorking;
}

// devaim can read the file at any moment, so the file takes its name once it is whole.
function writeActivity(file: string, isWorking: boolean): void {
  const temporaryFile = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify({ isWorking, owner: process.pid } satisfies AgentActivity));
  fs.renameSync(temporaryFile, file);
}
