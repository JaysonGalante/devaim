import fs from 'node:fs';
import type { OpenCodeEvent } from '@opencode/client';
import type { AgentActivity } from '#shared/agent-activity.ts';
import type { ACTIVITY_FILE_VARIABLE } from '../../domain/activity-file.ts';

// A plugin of OpenCode that tells devaim whether an agent that it started works, such as that of a review, and whether it waits
// for the user. It writes it in the file that devaim made for the agent. OpenCode ends the turn of an agent while its sub-agents
// still work, so an agent works as long as any session of its OpenCode does.
// OpenCode runs a copy of this file, alone: it can only import Node modules, and types.

// Written again, as the file runs alone. Its type is that of the constant of devaim, so they cannot differ.
const FILE_VARIABLE: typeof ACTIVITY_FILE_VARIABLE = 'DEVAIM_ACTIVITY_FILE';

const FOLLOWED_TYPES = [
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  'permission.asked',
  'permission.replied',
  'form.created',
  'form.replied',
  'form.cancelled',
] as const;

// OpenCode ends the last sub-agent of an agent a few milliseconds before it starts the agent again: the same work goes on.
const SAME_WORK_MS = 1000;

type FollowedEvent = Extract<OpenCodeEvent, { type: (typeof FOLLOWED_TYPES)[number] }>;
type ActivityState = Pick<AgentActivity, 'isWorking' | 'isWaitingForUser'>;

interface AgentContext {
  event: { subscribe(options: { types: readonly string[]; signal: AbortSignal }): AsyncIterable<FollowedEvent> };
}

interface FollowedAgent {
  readonly workingSessions: Set<string>;
  // The permissions and the questions that wait for the user, by id, each with its session.
  readonly requests: Map<string, string>;
  // When the work began, as an ISO date. It goes on after each answer of the user, and after a sub-agent.
  workingSince: string;
  // When the last session ended, in milliseconds. 0 until then.
  restedAt: number;
  // What the file says.
  state: ActivityState;
}

export default {
  id: 'devaim.activity',
  setup({ event }: AgentContext): () => void {
    const file = process.env[FILE_VARIABLE];
    const activity = file ? claimFile(file) : null;
    if (!file || !activity) return () => {};
    const agent = shareAgent(file, activity);
    const subscription = new AbortController();
    const followAgent = async () => {
      for await (const followed of event.subscribe({ types: FOLLOWED_TYPES, signal: subscription.signal })) {
        try {
          followEvent(agent, followed);
          tellActivity(file, agent);
        } catch {
          // The plugin goes on: the next event writes what this one could not.
        }
      }
    };
    followAgent().catch(() => {});
    return () => subscription.abort();
  },
};

// An OpenCode that the agent runs in its shell gets the same config and the same variables. The file is not for it: the
// first process that finds the file owns it, until devaim writes a new one for the next start. Null for the others.
function claimFile(file: string): AgentActivity | null {
  try {
    const activity = JSON.parse(fs.readFileSync(file, 'utf8')) as AgentActivity;
    if (activity.owner === undefined) writeActivity(file, activity);
    return activity.owner === undefined || activity.owner === process.pid ? activity : null;
  } catch {
    return null;
  }
}

// OpenCode loads a copy of this module for each folder that it opens. They all follow the same agent.
function shareAgent(file: string, { isWorking, isWaitingForUser, since }: AgentActivity): FollowedAgent {
  const shared = globalThis as unknown as Record<string, FollowedAgent | undefined>;
  return (shared[`devaim.activity:${file}`] ??= {
    workingSessions: new Set(),
    requests: new Map(),
    workingSince: since,
    restedAt: 0,
    state: { isWorking, isWaitingForUser },
  });
}

function followEvent({ workingSessions, requests }: FollowedAgent, { type, data }: FollowedEvent): void {
  switch (type) {
    case 'session.execution.started':
      workingSessions.add(data.sessionID);
      break;
    case 'session.execution.succeeded':
    case 'session.execution.failed':
    case 'session.execution.interrupted':
      workingSessions.delete(data.sessionID);
      // A session that ended asks for nothing any more, whether OpenCode says so or not.
      for (const [requestId, sessionId] of requests) if (sessionId === data.sessionID) requests.delete(requestId);
      break;
    case 'permission.asked':
      requests.set(data.id, data.sessionID);
      break;
    case 'permission.replied':
      requests.delete(data.requestID);
      break;
    case 'form.created':
      requests.set(data.form.id, data.form.sessionID);
      break;
    case 'form.replied':
    case 'form.cancelled':
      requests.delete(data.id);
      break;
    default:
      throw new Error(`No reaction to ${String(type satisfies never)}.`);
  }
}

function tellActivity(file: string, agent: FollowedAgent): void {
  const isWaitingForUser = agent.requests.size > 0;
  const isWorking = agent.workingSessions.size > 0;
  if (isWorking === agent.state.isWorking && isWaitingForUser === agent.state.isWaitingForUser) return;
  const now = new Date();
  if (isWorking && !agent.state.isWorking && now.getTime() - agent.restedAt > SAME_WORK_MS) agent.workingSince = now.toISOString();
  if (!isWorking && agent.state.isWorking) agent.restedAt = now.getTime();
  writeActivity(file, { isWorking, isWaitingForUser, since: isWorking && !isWaitingForUser ? agent.workingSince : now.toISOString() });
  agent.state = { isWorking, isWaitingForUser };
}

// devaim can read the file at any moment, so the file takes its name once it is whole.
function writeActivity(file: string, activity: AgentActivity): void {
  const temporaryFile = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify({ ...activity, owner: process.pid } satisfies AgentActivity));
  fs.renameSync(temporaryFile, file);
}
