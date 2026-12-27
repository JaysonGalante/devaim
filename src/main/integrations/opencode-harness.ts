import { randomUUID } from 'node:crypto';
import type { OpenCodeEvent, SessionMessageInfo } from '@opencode/client';
import type { AgentHandlers, AgentHarness, RunningAgent } from '#main/conversations/application/ports.ts';
import { DEVAIM_TERMINAL_OWNER_ENV, endOwnedProcesses } from '#main/shared/infrastructure/process-groups.ts';
import { waitAtMost } from '#main/shared/infrastructure/wait-at-most.ts';
import type { Conversation, ConversationChange } from '#shared/contract';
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
import { WORK_EVENT_TYPES, createWorkFollower } from './opencode-work.ts';

// The most that OpenCode gives in one answer.
const PAGE_SIZE = 200;
// A server that ends takes a few milliseconds. devaim kills one that hangs.
const CLOSE_TIMEOUT_MS = 1_500;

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
}: {
  binaryPath: string;
  environment: () => Record<string, string>;
  databaseGate: OpencodeDatabaseGate;
  // How long devaim waits for OpenCode to start to send its events.
  eventsTimeoutMs?: number;
}): AgentHarness {
  return {
    async start({ directory, sessionId, configContent }, handlers) {
      const env = { ...environment(), OPENCODE_CONFIG_CONTENT: configContent };
      const server = await startAgentServer({ binaryPath, cwd: directory, env, databaseGate });
      try {
        return await runAgent(server, { sessionId, eventsTimeoutMs }, handlers);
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
  { sessionId, eventsTimeoutMs }: { sessionId: string; eventsTimeoutMs: number },
  { onChange, onEnd }: AgentHandlers,
): Promise<RunningAgent> {
  const events = await openEvents(api, eventsTimeoutMs);
  const conversation = await readConversation(api, sessionId);
  const requests = createRequestFollower();
  let isClosed = false;
  // The events end with the server. When they end alone, devaim ends the server, as it could not follow the agent any more.
  const handleEnd = async (reason: string) => {
    if (isClosed) return;
    console.warn(`The OpenCode server of the session ${sessionId} ended: ${reason}`);
    await end();
    // devaim can close the agent meanwhile.
    if (!isClosed) onEnd();
  };
  void followConversation(events, createChangeDescriber(sessionId, requests), onChange).then(
    () => handleEnd('it sends no more events'),
    (error: unknown) => handleEnd((error as Error).message),
  );
  return {
    conversation,
    async send(text) {
      await api.session.prompt({ sessionID: sessionId, text });
    },
    async answerPermission(requestId, answer) {
      const { sessionId: sessionID } = findRequest(requests, requestId);
      await api.permission.reply({ sessionID, requestID: requestId, ...describePermissionAnswer(answer) });
    },
    async answerQuestions(requestId, answers) {
      const { sessionId: sessionID, fields } = findRequest(requests, requestId);
      if (answers) await api.session.form.reply({ sessionID, formID: requestId, answer: buildFormAnswer(fields, answers) });
      else await api.session.form.cancel({ sessionID, formID: requestId });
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
  const timer = setTimeout(() => subscription.abort(), timeoutMs);
  const types = [...CONVERSATION_EVENT_TYPES, ...REQUEST_EVENT_TYPES, ...WORK_EVENT_TYPES];
  const events = api.event.subscribe({ types, signal: subscription.signal })[Symbol.asyncIterator]();
  try {
    const { done } = await events.next();
    if (done) throw new Error('OpenCode did not send its events.');
    return events;
  } finally {
    clearTimeout(timer);
  }
}

async function followConversation(
  events: AsyncIterator<OpenCodeEvent>,
  describeChanges: (event: OpenCodeEvent) => ConversationChange[],
  onChange: (change: ConversationChange) => void,
): Promise<void> {
  for (let next = await events.next(); !next.done; next = await events.next()) describeChanges(next.value).forEach(onChange);
}

// Tells what each event changes. The messages are those of the agent alone. Its work and its requests are those of its
// sub-agents too.
function createChangeDescriber(sessionId: string, requests: RequestFollower): (event: OpenCodeEvent) => ConversationChange[] {
  const followWork = createWorkFollower();
  return (event) => {
    const isOfAgent = isOneOf(CONVERSATION_EVENT_TYPES, event) && event.data.sessionID === sessionId;
    return [
      isOfAgent ? describeConversationEvent(event) : null,
      ...(isOneOf([...REQUEST_EVENT_TYPES, ...WORK_EVENT_TYPES], event) ? requests.follow(event) : []),
      isOneOf(WORK_EVENT_TYPES, event) ? followWork(event) : null,
    ].filter((change) => change !== null);
  };
}

function findRequest(requests: RequestFollower, requestId: string): PendingRequest {
  const request = requests.find(requestId);
  if (!request) throw new Error(`The agent no longer asks ${requestId}.`);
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
