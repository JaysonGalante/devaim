import type { OpenCodeEvent, SessionInboxInfo } from '@opencode/client';
import type { ImplementationState, PlanResultReference } from '#shared/contract';
import { DEFAULT_AGENT_ID } from '#shared/conversation-changes.ts';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type ConversationEvent, SUB_AGENT_TOOL, isEventOfType, readRequest } from './opencode-conversation.ts';
import { WORK_EVENT_TYPES } from './opencode-work.ts';

const IMPLEMENTATION_EVENT_TYPES = [
  ...WORK_EVENT_TYPES,
  'session.created',
  'session.inbox.enqueued',
  'session.inbox.cancelled',
  'session.inbox.delivered',
  'session.step.started',
  'session.step.ended',
  'session.tool.input.started',
  'session.tool.failed',
  'session.tool.success',
] as const satisfies readonly OpenCodeEvent['type'][];

type AgentEvent = OpenCodeEvent | ConversationEvent;
type Outcome = 'finished' | 'interrupted';
type ImplementationEvent = Extract<AgentEvent, { type: (typeof IMPLEMENTATION_EVENT_TYPES)[number] }>;
type EventData<Type extends ImplementationEvent['type']> = Extract<ImplementationEvent, { type: Type }>['data'];
type ExecutionEnd = Extract<ImplementationEvent, { type: Exclude<(typeof WORK_EVENT_TYPES)[number], 'session.execution.started'> }>;

interface Attempt {
  id: string;
  hasBuildStep: boolean;
  wasRerouted: boolean;
  rootOutcome: Outcome | null;
  wasInterrupted: boolean;
  stopped?: true;
}

interface ChildSession {
  parentID: string;
  sendsResults: boolean;
  running?: ChildRound;
  // A fast round can end before the parent tool confirms that this session sends results.
  lastEnded?: ChildRound;
  // A reused session can start another round before its previous result reaches the parent.
  awaitingResults: ChildRound[];
}

interface ChildRound {
  owner: Attempt | undefined;
}

interface QueuedResult {
  reference: PlanResultReference;
  round: ChildRound;
}

export function followImplementationExecutions(
  sessionID: string,
  waiting: readonly SessionInboxInfo[],
  tell: (id: string, state: ImplementationState) => void,
  recordResult?: (result: PlanResultReference, isQueued: boolean) => void,
) {
  const rootInbox = new Set<string>();
  const expected = new Map<string, string>();
  const attempts = new Set<Attempt>();
  const delivered = new Set<string>();
  const children = new Map<string, ChildSession>();
  const results = new Map<string, QueuedResult>();
  const subAgentCalls = new Set<string>();
  let root: { attempt: Attempt; finishedReply: boolean } | undefined;

  for (const item of waiting) rememberRootInput(item.id, item);

  return {
    isActive: () => attempts.size > 0,
    isAwaitingDelivery: () => expected.size > 0,
    ownsResult: (inboxID: string) => hasActiveOwner(results.get(inboxID)),
    hasPendingResults: () => results.values().some(hasActiveOwner),
    hasStoppedResults: () => nextStoppedResult() !== undefined,
    expectDelivery,
    forgetExpectedDelivery,
    stopActiveAttempts,
    discardStoppedResults,
    follow,
  };

  function isActiveAttempt(attempt: Attempt | undefined): attempt is Attempt {
    return attempt !== undefined && attempts.has(attempt);
  }

  function hasActiveOwner(result: QueuedResult | undefined): boolean {
    return isActiveAttempt(result?.round.owner);
  }

  function finishAttempt(attempt: Attempt, outcome: Outcome): void {
    attempts.delete(attempt);
    tell(attempt.id, outcome);
  }

  function settle(attempt: Attempt | undefined) {
    if (!isActiveAttempt(attempt) || !attempt.rootOutcome) return;
    for (const child of children.values()) {
      if (child.running?.owner === attempt || child.awaitingResults.some(({ owner }) => owner === attempt)) return;
    }
    if (results.values().some(({ round }) => round.owner === attempt)) return;
    finishAttempt(attempt, attempt.wasInterrupted ? 'interrupted' : attempt.rootOutcome);
  }

  function endRoot(outcome: Outcome) {
    if (!root) return;
    const { attempt } = root;
    root = undefined;
    attempt.rootOutcome = attempt.hasBuildStep && !attempt.wasRerouted ? outcome : 'interrupted';
    if (attempt.rootOutcome === 'interrupted') attempt.wasInterrupted = true;
    settle(attempt);
  }

  function parentAttempt(parentID: string): Attempt | undefined {
    return parentID === sessionID ? root?.attempt : children.get(parentID)?.running?.owner;
  }

  function startChild(child: ChildSession, owner: Attempt | undefined) {
    child.lastEnded = undefined;
    child.running ??= { owner };
    child.running.owner ??= owner;
  }

  function readResult(session: string, { owner }: ChildRound) {
    if (!isActiveAttempt(owner)) return;
    if (session === sessionID) {
      if (root?.attempt !== owner) endRoot(root?.finishedReply ? 'finished' : 'interrupted');
      root = { attempt: owner, finishedReply: false };
      owner.rootOutcome = null;
    } else {
      const parent = children.get(session);
      if (parent) startChild(parent, owner);
    }
  }

  function takeResult(inboxId: string): ChildRound | undefined {
    const result = results.get(inboxId);
    if (!result) return undefined;
    results.delete(inboxId);
    if (result.round.owner) recordResult?.(result.reference, false);
    return result.round;
  }

  function nextStoppedResult() {
    return results.values().find(({ round }) => round.owner?.stopped);
  }

  function forgetResult(inboxID: string): void {
    settle(takeResult(inboxID)?.owner);
  }

  function expectDelivery(inboxID: string, implementationId: string): void {
    if (!delivered.has(inboxID)) expected.set(inboxID, implementationId);
  }

  function forgetExpectedDelivery(inboxID: string): void {
    if (!rootInbox.has(inboxID)) expected.delete(inboxID);
  }

  function rememberRootInput(inboxID: string, item: EventData<'session.inbox.enqueued'>['item']): void {
    if (item.type === 'user' || item.type === 'synthetic') rootInbox.add(inboxID);
    if (item.type !== 'user') return;
    const request = readRequest(item.payload.metadata);
    if (request?.kind === 'implement-plan') expected.set(inboxID, request.implementationId);
  }

  function takeRootInput(inboxID: string) {
    const implementationId = expected.get(inboxID);
    expected.delete(inboxID);
    return { implementationId, wasRootInput: rootInbox.delete(inboxID) };
  }

  function stopActiveAttempts(): void {
    root = undefined;
    for (const attempt of attempts) {
      attempt.stopped = true;
      finishAttempt(attempt, 'interrupted');
    }
  }

  async function discardStoppedResults(cancel: (result: PlanResultReference) => Promise<void>): Promise<void> {
    // The server can be idle even though an approved result is still queued behind the interrupted message.
    for (let result = nextStoppedResult(); result; result = nextStoppedResult()) {
      await cancel(result.reference);
      forgetResult(result.reference.inboxId);
    }
  }

  function followEnqueue({ sessionID: recipient, item, inboxID }: EventData<'session.inbox.enqueued'>): PlanResultReference | undefined {
    if (recipient === sessionID) rememberRootInput(inboxID, item);
    else if (item.type === 'user') {
      const child = children.get(recipient);
      if (child) startChild(child, parentAttempt(child.parentID));
    }

    if (item.type !== 'synthetic') return;
    const metadata = item.payload.metadata;
    if (metadata?.source !== 'subagent' || typeof metadata.childID !== 'string') return;
    const child = children.get(metadata.childID);
    if (child?.parentID !== recipient) return;
    const round = child.awaitingResults.shift() ?? (!child.sendsResults ? child.lastEnded : undefined);
    child.sendsResults = true;
    if (!round) return;
    const reference = { sessionId: recipient, inboxId: inboxID };
    results.set(inboxID, { reference, round });
    if (round.owner) recordResult?.(reference, true);
    // A result from a stopped attempt may arrive after the server becomes idle.
    if (round.owner?.stopped) return reference;
  }

  function followDelivery({ sessionID: recipient, inboxID }: EventData<'session.inbox.delivered'>): void {
    const result = takeResult(inboxID);
    if (result) readResult(recipient, result);
    if (recipient !== sessionID) return;
    const { implementationId, wasRootInput } = takeRootInput(inboxID);
    if (delivered.has(inboxID) || (implementationId === undefined && !wasRootInput)) return;
    // OpenCode can drain the inbox inside one execution, after it has already answered the previous message.
    if (root?.finishedReply) endRoot('finished');
    if (implementationId === undefined) return;
    delivered.add(inboxID);
    endRoot('interrupted');
    const attempt: Attempt = { id: implementationId, hasBuildStep: false, wasRerouted: false, rootOutcome: null, wasInterrupted: false };
    attempts.add(attempt);
    root = { attempt, finishedReply: false };
    tell(implementationId, 'delivered');
  }

  function followStepStart({ sessionID: session, agent }: EventData<'session.step.started'>): void {
    if (session !== sessionID || !root) return;
    const { attempt } = root;
    root.finishedReply = false;
    if (agent !== DEFAULT_AGENT_ID) attempt.wasRerouted = true;
    else if (!attempt.hasBuildStep && !attempt.wasRerouted) {
      attempt.hasBuildStep = true;
      tell(attempt.id, 'started');
    }
  }

  function followToolSuccess(data: EventData<'session.tool.success'>): void {
    // A subagent tool confirms that this child sends a result after every round of work.
    if (!subAgentCalls.delete(toolCallKey(data))) return;
    const { sessionID: parentID, metadata } = data;
    if (metadata?.status !== 'running' || typeof metadata.sessionID !== 'string') return;
    const id = metadata.sessionID;
    const child = children.get(id) ?? buildChildSession(parentID);
    if (child.parentID !== parentID) return;
    const owner = parentAttempt(parentID);
    if (child.running) child.running.owner ??= owner;
    if (!child.sendsResults && child.lastEnded) child.awaitingResults.push(child.lastEnded);
    else if (!child.running && !child.lastEnded) startChild(child, owner);
    child.sendsResults = true;
    children.set(id, child);
  }

  function followExecutionEnd({ type, data: { sessionID: session } }: ExecutionEnd): void {
    const outcome = type === 'session.execution.succeeded' ? 'finished' : 'interrupted';
    if (session === sessionID) {
      endRoot(outcome);
      return;
    }
    const child = children.get(session);
    if (!child) return;
    const round = child.running;
    child.running = undefined;
    if (round) {
      if (round.owner && outcome === 'interrupted') round.owner.wasInterrupted = true;
      child.lastEnded = round;
    }
    if (type === 'session.deleted') {
      children.delete(session);
      for (const { owner } of child.awaitingResults) settle(owner);
    } else if (round && child.sendsResults) {
      child.awaitingResults.push(round);
    }
    settle(round?.owner);
  }

  function follow(event: AgentEvent): PlanResultReference | undefined {
    if (!isEventOfType(IMPLEMENTATION_EVENT_TYPES, event)) return;
    const { type, data } = event;
    switch (type) {
      case 'session.created':
        if (data.parentID) children.set(data.sessionID, buildChildSession(data.parentID));
        break;
      case 'session.inbox.enqueued':
        return followEnqueue(data);
      case 'session.inbox.cancelled':
        takeRootInput(data.inboxID);
        forgetResult(data.inboxID);
        break;
      case 'session.inbox.delivered':
        followDelivery(data);
        break;
      case 'session.step.started':
        followStepStart(data);
        break;
      case 'session.step.ended':
        if (data.sessionID === sessionID && root) root.finishedReply = data.finish === 'stop';
        break;
      case 'session.tool.input.started':
        if (data.name === SUB_AGENT_TOOL) subAgentCalls.add(toolCallKey(data));
        break;
      case 'session.tool.failed':
        subAgentCalls.delete(toolCallKey(data));
        break;
      case 'session.tool.success':
        followToolSuccess(data);
        break;
      case 'session.execution.started': {
        const child = children.get(data.sessionID);
        if (child && !child.running) startChild(child, undefined);
        break;
      }
      case 'session.execution.succeeded':
      case 'session.execution.failed':
      case 'session.execution.interrupted':
      case 'session.deleted':
        followExecutionEnd(event);
        break;
      default:
        throw new UnreachableCaseError(type);
    }
  }
}

function buildChildSession(parentID: string): ChildSession {
  return { parentID, sendsResults: false, awaitingResults: [] };
}

function toolCallKey({ sessionID, assistantMessageID, id }: { sessionID: string; assistantMessageID: string; id: string }): string {
  return JSON.stringify([sessionID, assistantMessageID, id]);
}
