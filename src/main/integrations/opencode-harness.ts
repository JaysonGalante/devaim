import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import type { OpenCodeEvent, SessionMessageInfo } from '@opencode/client';
import type { AgentHandlers, AgentHarness, RunningAgent } from '#main/conversations/application/ports.ts';
import { DEVAIM_TERMINAL_OWNER_ENV, endOwnedProcesses } from '#main/shared/infrastructure/process-groups.ts';
import { waitAtMost } from '#main/shared/infrastructure/wait-at-most.ts';
import type { Conversation, ConversationChange } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import {
  CONVERSATION_EVENT_TYPES,
  describeConversationEvent,
  describeSessionMessage,
  listWaitingMessages,
} from './opencode-conversation.ts';
import type { OpencodeDatabaseGate } from './opencode-database-gate.ts';
import { type OpencodeServerApi, REQUEST_TIMEOUT_MS, startOpencodeServerSession } from './opencode-server.ts';
import {
  type PendingRequest,
  REQUEST_EVENT_TYPES,
  type RequestFollower,
  buildFormAnswer,
  createRequestFollower,
  describePermissionAnswer,
} from './opencode-requests.ts';
import { WORK_EVENT_TYPES, type WorkFollower, createWorkFollower } from './opencode-work.ts';

const MOVE_EVENT_TYPES = ['session.moved'] as const;
// The most that OpenCode gives in one answer.
const PAGE_SIZE = 200;
// A server that ends takes a few milliseconds. devaim kills one that hangs.
const CLOSE_TIMEOUT_MS = 1_500;
const STOP_TIMEOUT_MS = 10_000;
const STOP_CHECK_MS = 20;

interface AgentServer {
  api: OpencodeServerApi;
  // Ends the server, and the programs that its agent left running.
  end(): Promise<void>;
}

// Runs the agent of each project in an OpenCode server of its own, with the config of the project. Nobody but devaim can use
// this server: it listens on this computer only, with a password that devaim keeps in memory.
export function createOpencodeHarness({
  binaryPath,
  environment,
  databaseGate,
  eventsTimeoutMs = REQUEST_TIMEOUT_MS,
  stopTimeoutMs = STOP_TIMEOUT_MS,
}: {
  binaryPath: string;
  environment: () => Record<string, string>;
  databaseGate: OpencodeDatabaseGate;
  // How long devaim waits for OpenCode to start to send its events.
  eventsTimeoutMs?: number;
  // How long the agent has to stop.
  stopTimeoutMs?: number;
}): AgentHarness {
  return {
    async start({ directory, sessionId, configContent }, handlers) {
      const env = { ...environment(), OPENCODE_CONFIG_CONTENT: configContent };
      const server = await startAgentServer({ binaryPath, cwd: directory, env, databaseGate });
      try {
        return await runAgent(server, { sessionId, eventsTimeoutMs, stopTimeoutMs }, handlers);
      } catch (error) {
        await server.end();
        throw error;
      }
    },
  };
}

async function startAgentServer(options: Parameters<typeof startOpencodeServerSession>[0]): Promise<AgentServer> {
  // The programs that the agent starts inherit it, so devaim finds those that are left.
  const owner = randomUUID();
  const { api, close } = await startOpencodeServerSession({ ...options, env: { ...options.env, [DEVAIM_TERMINAL_OWNER_ENV]: owner } });
  return {
    api,
    async end() {
      await waitAtMost(close(), CLOSE_TIMEOUT_MS);
      await endOwnedProcesses({ ownerMatch: { value: owner, isExact: true } });
    },
  };
}

async function runAgent(
  { api, end }: AgentServer,
  { sessionId, eventsTimeoutMs, stopTimeoutMs }: { sessionId: string; eventsTimeoutMs: number; stopTimeoutMs: number },
  { onChange, onMove, onEnd }: AgentHandlers,
): Promise<RunningAgent> {
  const events = await openEvents(api, eventsTimeoutMs);
  const conversation = await readConversation(api, sessionId);
  let isClosed = false;
  const tell = (change: ConversationChange) => {
    if (!isClosed) onChange(change);
  };
  const requests = createRequestFollower();
  const work = createWorkFollower((isWorking) => tell({ kind: 'work-changed', isWorking }));
  // The events end with the server. When they end alone, devaim ends the server, as it could not follow the agent any more.
  const handleEnd = async (reason: string) => {
    if (isClosed) return;
    console.warn(`The OpenCode server of the session ${sessionId} ended: ${reason}`);
    await end();
    // devaim can close the agent meanwhile.
    if (isClosed) return;
    isClosed = true;
    onEnd();
  };
  const move = (directory: string) => {
    if (!isClosed) onMove(directory);
  };
  let stopping = Promise.resolve();
  const handle = createEventHandler(sessionId, { requests, work }, { onChange: tell, onMove: move });
  void followEvents(events, handle).then(
    () => handleEnd('it sends no more events'),
    (error: unknown) => handleEnd((error as Error).message),
  );
  return {
    conversation,
    async send(text) {
      // The stop would stop what comes with this message too.
      await stopping.catch(() => {});
      await work.start(sessionId, () => api.session.prompt({ sessionID: sessionId, text }));
    },
    async switchModel(model) {
      await api.session.switchModel({ sessionID: sessionId, model });
    },
    async takeBack(messageId) {
      await api.session.inbox.cancel({ sessionID: sessionId, inboxID: messageId });
    },
    stop: () => (stopping = stopWork(api, work, { sessionId, timeoutMs: stopTimeoutMs })),
    async answerPermission(requestId, answer) {
      const { sessionId: sessionID } = findRequest(requests, requestId);
      const reply = () => api.permission.reply({ sessionID, requestID: requestId, ...describePermissionAnswer(answer) });
      if (answer.kind === 'denied' && answer.reason === null) await refuse(api, work, sessionID, reply);
      else await reply();
    },
    async answerQuestions(requestId, answers) {
      const { sessionId: sessionID, fields } = findRequest(requests, requestId);
      const form = { sessionID, formID: requestId };
      if (answers) await api.session.form.reply({ ...form, answer: buildFormAnswer(fields, answers) });
      else await refuse(api, work, sessionID, () => api.session.form.cancel(form));
    },
    close() {
      isClosed = true;
      return end();
    },
  };
}

// The events from now on. OpenCode first tells that it sends them, and only that has a time limit.
async function openEvents(api: OpencodeServerApi, timeoutMs: number): Promise<AsyncIterator<OpenCodeEvent>> {
  const subscription = new AbortController();
  const timer = globalThis.setTimeout(() => subscription.abort(), timeoutMs);
  const types = [...CONVERSATION_EVENT_TYPES, ...REQUEST_EVENT_TYPES, ...WORK_EVENT_TYPES, ...MOVE_EVENT_TYPES];
  const events = api.event.subscribe({ types, signal: subscription.signal })[Symbol.asyncIterator]();
  try {
    const { done } = await events.next();
    if (done) throw new Error('OpenCode did not send its events.');
    return events;
  } finally {
    clearTimeout(timer);
  }
}

async function followEvents(events: AsyncIterator<OpenCodeEvent>, handle: (event: OpenCodeEvent) => void): Promise<void> {
  for (let next = await events.next(); !next.done; next = await events.next()) handle(next.value);
}

// Tells what each event changes. The messages are those of the agent alone. Its work and its requests are those of its
// sub-agents too.
function createEventHandler(
  sessionId: string,
  { requests, work }: { requests: RequestFollower; work: WorkFollower },
  { onChange, onMove }: Pick<AgentHandlers, 'onChange' | 'onMove'>,
): (event: OpenCodeEvent) => void {
  return (event) => {
    if (isOneOf(CONVERSATION_EVENT_TYPES, event) && event.data.sessionID === sessionId) {
      const change = describeConversationEvent(event);
      if (change) onChange(change);
    }
    if (isOneOf([...REQUEST_EVENT_TYPES, ...WORK_EVENT_TYPES], event)) requests.follow(event).forEach(onChange);
    if (isOneOf(WORK_EVENT_TYPES, event)) work.follow(event);
    if (isOneOf(MOVE_EVENT_TYPES, event) && event.data.sessionID === sessionId) onMove(event.data.location.directory);
    // The user writes the other messages, and starts the agent.
    if (event.type === 'session.inbox.enqueued' && event.data.item.type === 'synthetic') work.expectStart(event.data.sessionID);
  };
}

// Stops the sub-agents first. An agent that waited for them starts again, as OpenCode tells it that they stopped: devaim then
// stops it too. One that works meanwhile stops last, so that nothing starts it again.
async function stopWork(
  api: OpencodeServerApi,
  work: WorkFollower,
  { sessionId, timeoutMs }: { sessionId: string; timeoutMs: number },
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (work.isWorking()) {
    if (Date.now() > deadline) throw new UserFacingError('errors.agents.notStopped');
    const working = work.listWorkingSessions();
    const subAgents = working.filter((id) => id !== sessionId);
    await Promise.all((subAgents.length > 0 ? subAgents : working).map((sessionID) => api.session.interrupt({ sessionID })));
    await setTimeout(STOP_CHECK_MS);
  }
}

// A refusal stops the session that asked. When a message of the user waits there, devaim starts the session again to read it:
// the agent has not stopped in between.
async function refuse(api: OpencodeServerApi, work: WorkFollower, sessionID: string, reply: () => Promise<void>): Promise<void> {
  await work.bridge(async () => {
    await reply();
    if (listWaitingMessages(await api.session.inbox.list({ sessionID })).length === 0) return;
    const started = work.waitForStart(sessionID);
    await api.session.interrupt({ sessionID, resume: true });
    await started;
  });
}

function findRequest(requests: RequestFollower, requestId: string): PendingRequest {
  const request = requests.find(requestId);
  if (!request) throw new UserFacingError('errors.agents.requestClosed');
  return request;
}

async function readConversation(api: OpencodeServerApi, sessionID: string): Promise<Conversation> {
  const messages = await listMessages(api, sessionID);
  const inbox = await api.session.inbox.list({ sessionID });
  return {
    entries: messages.flatMap((message) => describeSessionMessage(message) ?? []),
    waitingMessages: listWaitingMessages(inbox),
    // The server has just started, so nothing runs in it, and nothing waits for the user.
    requests: [],
    isWorking: false,
  };
}

// OpenCode gives a cursor on the last page too: only a page that is not full tells the end.
async function listMessages(api: OpencodeServerApi, sessionID: string): Promise<SessionMessageInfo[]> {
  const messages: SessionMessageInfo[] = [];
  let page = await api.message.list({ sessionID, limit: PAGE_SIZE, order: 'asc' });
  messages.push(...page.data);
  while (page.data.length === PAGE_SIZE && page.cursor.next) {
    page = await api.message.list({ sessionID, limit: PAGE_SIZE, cursor: page.cursor.next });
    messages.push(...page.data);
  }
  return messages;
}

function isOneOf<Type extends OpenCodeEvent['type']>(
  types: readonly Type[],
  event: OpenCodeEvent,
): event is Extract<OpenCodeEvent, { type: Type }> {
  return (types as readonly string[]).includes(event.type);
}
