import type { Conversation, ConversationEntry, ConversationUsage, TodoItem } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { AgentState } from './agent-start.ts';

// What the agent does, for the user. The last three are how its last work ended.
export type RunState = 'not-started' | 'starting' | 'ended' | 'ready' | 'waiting' | 'working' | 'stopped' | 'failed' | 'done';

export type PlanProgress = 'awaiting-approval' | 'approved' | 'implementing' | 'interrupted';

export interface RunStep {
  id?: 'plan-approval' | 'implementation';
  title: Text;
  status: TodoItem['status'];
}

export function describePlanSteps(progress: PlanProgress): RunStep[] {
  return [
    { id: 'plan-approval', title: text('conversations.plan.approval'), status: progress === 'awaiting-approval' ? 'active' : 'done' },
    {
      id: 'implementation',
      title: text(progress === 'interrupted' ? 'conversations.plan.implementationInterrupted' : 'conversations.plan.implementation'),
      status: progress === 'implementing' ? 'active' : 'pending',
    },
  ];
}

// From this share of its context on, the agent will soon work from a summary.
const NEARLY_FULL = 0.8;

export function findRunState(
  agent: AgentState,
  { requests, isWorking, entries, lastRun }: Pick<Conversation, 'requests' | 'isWorking' | 'entries' | 'lastRun'>,
): RunState {
  if (agent !== 'running') return agent;
  if (requests.length > 0) return 'waiting';
  if (isWorking) return 'working';
  // What ended before this agent started is no news.
  return lastRun ? findRunEnd(entries.at(-1)) : 'ready';
}

function findRunEnd(last: ConversationEntry | undefined): RunState {
  switch (last?.kind) {
    // The agent has not answered it, such as after a restart.
    case 'user-message':
    case undefined:
      return 'ready';
    case 'stopped-run':
      return 'stopped';
    case 'failed-run':
      return 'failed';
    case 'agent-step':
    case 'summary':
      return 'done';
    default:
      throw new UnreachableCaseError(last);
  }
}

export function describeRunState(state: RunState): Text {
  switch (state) {
    case 'not-started':
      return text('conversations.run.notStarted');
    case 'starting':
      return text('conversations.run.starting');
    case 'ended':
      return text('conversations.run.ended');
    case 'ready':
      return text('conversations.run.ready');
    case 'waiting':
      return text('conversations.run.waiting');
    case 'working':
      return text('conversations.run.working');
    case 'stopped':
      return text('conversations.run.stopped');
    case 'failed':
      return text('conversations.run.failed');
    case 'done':
      return text('conversations.run.done');
    default:
      throw new UnreachableCaseError(state);
  }
}

// In short, only the numbers.
export interface Progress {
  readonly label: Text;
  readonly short: Text;
}

// Where the agent is in its steps. An agent at rest is on none of them, even when it left some. Null without steps.
export function describeProgress(todoList: readonly Pick<TodoItem, 'status'>[], isWorking: boolean): Progress | null {
  const count = todoList.length;
  if (count === 0) return null;
  const done = todoList.filter(({ status }) => status === 'done').length;
  if (!isWorking || done === count) {
    return {
      label: text('conversations.run.stepsDone', { done, count }),
      short: text('conversations.run.stepShort', { step: done, count }),
    };
  }
  const active = todoList.findIndex(({ status }) => status === 'active');
  const step = active === -1 ? done + 1 : active + 1;
  return { label: text('conversations.run.step', { step, count }), short: text('conversations.run.stepShort', { step, count }) };
}

// How much of its context the model uses, from 0 to 1. Null when nothing tells its limit, or when it is wrong: the model uses more.
export function findContextShare({ contextTokens, contextLimit }: ConversationUsage): number | null {
  if (contextTokens === null || contextLimit === null || contextTokens > contextLimit) return null;
  return contextTokens / contextLimit;
}

export function isNearlyFull(share: number): boolean {
  return share >= NEARLY_FULL;
}
