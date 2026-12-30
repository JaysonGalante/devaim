import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import type { OpenCodeEvent, SessionInfo, SessionMessageInfo } from '@opencode/client';
import type { AgentHandlers, AgentHarness, RunningAgent } from '#main/conversations/application/ports.ts';
import type { MessageFile } from '#main/conversations/domain/agent-message.ts';
import { DEVAIM_TERMINAL_OWNER_ENV, endOwnedProcesses } from '#main/shared/infrastructure/process-groups.ts';
import { waitAtMost } from '#main/shared/infrastructure/wait-at-most.ts';
import type { Conversation, ConversationChange, MessageChoices } from '#shared/contract';
import { DEFAULT_AGENT_ID, EMPTY_CONVERSATION } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import {
  CONVERSATION_EVENT_TYPES,
  type ConversationFollower,
  createConversationFollower,
  describeSessionMessages,
  listWaitingMessages,
} from './opencode-conversation.ts';
import { CHOICE_EVENT_TYPES, readChoices } from './opencode-choices.ts';
import type { OpencodeDatabaseGate } from './opencode-database-gate.ts';
import { createCommandRunner } from './opencode-command-runner.ts';
import { readMedia } from './opencode-media.ts';
import { checkMessageFiles } from './opencode-message-files.ts';
import { PAGE_SIZE, readPages } from './opencode-pages.ts';
import { buildPrompt } from './opencode-prompt.ts';
import { type OpencodeServerApi, REQUEST_TIMEOUT_MS, startOpencodeServerSession } from './opencode-server.ts';
import {
  type PendingRequest,
  REQUEST_EVENT_TYPES,
  type RequestFollower,
  buildFormAnswer,
  createRequestFollower,
  describePermissionAnswer,
} from './opencode-requests.ts';
import { fetchSubAgentCosts, fetchSubAgentSession } from './opencode-sub-agents.ts';
import { describeTodoList } from './opencode-todo-list.ts';
import {
  USAGE_EVENT_TYPES,
  type UsageFollower,
  buildModelKey,
  createUsageFollower,
  describeUsage,
  findLastModel,
} from './opencode-usage.ts';
import { WORK_EVENT_TYPES, type WorkFollower, createWorkFollower } from './opencode-work.ts';

const MOVE_EVENT_TYPES = ['session.moved'] as const;
// A server that ends takes a few milliseconds. devaim kills one that hangs.
const CLOSE_TIMEOUT_MS = 1_500;
const STOP_TIMEOUT_MS = 10_000;
const STOP_CHECK_MS = 20;
// More than the user reads before they type more.
const FOUND_FILES_LIMIT = 20;
// The project itself, among the folders that OpenCode finds.
const PROJECT_FOLDER = '/';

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
  const session = await api.session.get({ sessionID: sessionId });
  // The agent goes on where it was, which can be another worktree than the one of the project.
  let { directory } = session.location;
  const choices = await readChoicesIfAny(api, directory);
  const sessionMessages = await listMessages(api, sessionId);
  const conversation = { ...(await readConversation(api, session, sessionMessages)), choices };
  let isClosed = false;
  const tell = (change: ConversationChange) => {
    if (!isClosed) onChange(change);
  };
  const requests = createRequestFollower();
  const work = createWorkFollower((isWorking) => tell({ kind: 'work-changed', isWorking, at: new Date().toISOString() }));
  // The events end with the server. When they end alone, devaim ends the server, as it could not follow the agent any more.
  const handleEnd = async (reason: unknown) => {
    if (isClosed) return;
    console.warn(`The OpenCode server of the session ${sessionId} ended:`, reason);
    await end();
    // devaim can close the agent meanwhile.
    if (isClosed) return;
    isClosed = true;
    onEnd();
  };
  const refreshChoices = createChoiceFollower(choices, () => readChoices(api, directory), {
    tell,
    // The server ends with its agent, and the read with it.
    onFailure: (error) => {
      if (!isClosed) console.warn('Could not read the choices of OpenCode again:', error);
    },
  });
  const warnOfUsage = (error: unknown) => {
    if (!isClosed) console.warn('Could not read what the conversation uses:', error);
  };
  const usage = createUsageFollower(
    sessionId,
    { usage: conversation.usage, model: findLastModel(sessionMessages) },
    {
      readContextLimits: () => readContextLimits(api, directory),
      readSubAgentCosts: () => fetchSubAgentCosts(api, sessionId),
      onChange: (next) => tell({ kind: 'usage-changed', usage: next }),
      onFailure: warnOfUsage,
    },
  );
  const command = createCommandRunner(api, sessionId);
  const move = (nextDirectory: string) => {
    directory = nextDirectory;
    refreshChoices();
    if (!isClosed) onMove(directory);
  };
  // Gives the agent something to work on, once its files are checked.
  const give = async ({ files = [] }: { files?: MessageFile[] }, send: () => Promise<unknown>) => {
    await checkMessageFiles(files, directory);
    try {
      // What joins a command that still works has its model.
      if (!work.isWorking()) await command.restoreModel();
      await work.start(sessionId, send);
    } catch (error) {
      // A command can run for minutes before it gives its message, and the agent end meanwhile, as when the project moves.
      if (isClosed || isConnectionLost(error)) throw new UserFacingError('errors.agents.agentEnded');
      throw error;
    }
  };
  const messages = createConversationFollower(() => directory);
  const handle = createEventHandler(
    sessionId,
    { messages, requests, work, usage },
    { onChange: tell, onMove: move, onOtherChoices: refreshChoices },
  );
  void followEvents(events, handle).then(() => handleEnd('it sends no more events'), handleEnd);
  // The conversation opens without them.
  usage.complete().catch(warnOfUsage);
  return {
    conversation,
    send: (message) => give(message, () => api.session.prompt({ sessionID: sessionId, ...buildPrompt(message, directory) })),
    runCommand: (asked) => give(asked, () => command.run(asked, directory)),
    async switchAgent(agentId) {
      await api.session.switchAgent({ sessionID: sessionId, agent: agentId });
    },
    async findFiles(query) {
      const { data } = await api.file.find({ location: { directory }, query, limit: FOUND_FILES_LIMIT });
      const found = data.filter(({ path }) => path !== PROJECT_FOLDER && hasLettersInOrder(path, query));
      return found.map(({ type, path }) => ({ kind: type === 'directory' ? 'folder' : 'file', path }));
    },
    readMedia: (mediaId) => readMedia(api, sessionId, mediaId),
    async readSubAgent(subAgentId) {
      const { location } = await fetchSubAgentSession(api, subAgentId, sessionId);
      const place = { sessionID: subAgentId, directory: location.directory };
      return describeSessionMessages(await listMessages(api, subAgentId), place);
    },
    async switchModel(model) {
      command.noteModel(model);
      await api.session.switchModel({ sessionID: sessionId, model });
    },
    async takeBack(messageId) {
      await api.session.inbox.cancel({ sessionID: sessionId, inboxID: messageId });
    },
    stop() {
      command.stop();
      return stopWork(api, work, { sessionId, timeoutMs: stopTimeoutMs });
    },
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
  const types = [
    ...new Set([
      ...CONVERSATION_EVENT_TYPES,
      ...REQUEST_EVENT_TYPES,
      ...WORK_EVENT_TYPES,
      ...USAGE_EVENT_TYPES,
      ...MOVE_EVENT_TYPES,
      ...CHOICE_EVENT_TYPES,
    ]),
  ];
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
  {
    messages,
    requests,
    work,
    usage,
  }: { messages: ConversationFollower; requests: RequestFollower; work: WorkFollower; usage: UsageFollower },
  { onChange, onMove, onOtherChoices }: Pick<AgentHandlers, 'onChange' | 'onMove'> & { onOtherChoices(): void },
): (event: OpenCodeEvent) => void {
  return (event) => {
    if (isOneOf(CONVERSATION_EVENT_TYPES, event) && event.data.sessionID === sessionId) {
      const change = messages.follow(event);
      if (change) onChange(change);
    }
    if (isOneOf([...REQUEST_EVENT_TYPES, ...WORK_EVENT_TYPES], event)) requests.follow(event).forEach(onChange);
    if (isOneOf(WORK_EVENT_TYPES, event)) {
      work.follow(event);
      const workingSubAgentIds = work.listWorkingSessions().filter((id) => id !== sessionId);
      if (event.data.sessionID !== sessionId) onChange({ kind: 'sub-agents-changed', workingSubAgentIds });
    }
    if (isOneOf(USAGE_EVENT_TYPES, event)) usage.follow(event);
    if (isOneOf(CHOICE_EVENT_TYPES, event)) onOtherChoices();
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

// OpenCode also gives files that are far from the words, such as "total.ts" for "alice". The user may be writing a name.
function hasLettersInOrder(path: string, words: string): boolean {
  const wanted = [...words.toLowerCase()];
  let place = 0;
  for (const letter of path.toLowerCase()) if (letter === wanted[place]) place += 1;
  return place === wanted.length;
}

// What fetch() says of a server that is gone.
function isConnectionLost(error: unknown): boolean {
  return error instanceof TypeError && error.message === 'fetch failed';
}

function findRequest(requests: RequestFollower, requestId: string): PendingRequest {
  const request = requests.find(requestId);
  if (!request) throw new UserFacingError('errors.agents.requestClosed');
  return request;
}

// Reads the choices again each time OpenCode says that they changed, and tells those that did. OpenCode says it for each list, often at
// once, and only the last answer counts.
function createChoiceFollower(
  first: MessageChoices,
  read: () => Promise<MessageChoices>,
  { tell, onFailure }: { tell(change: ConversationChange): void; onFailure(error: unknown): void },
): () => void {
  let known = first;
  let readCount = 0;
  return () => {
    const count = (readCount += 1);
    const tellOthers = (choices: MessageChoices) => {
      if (count !== readCount || isDeepStrictEqual(choices, known)) return;
      known = choices;
      tell({ kind: 'choices-changed', choices });
    };
    // Those that the user has stay, such as when the agent ends meanwhile.
    read().then(tellOthers, onFailure);
  };
}

// The agent works without them, so a list that OpenCode cannot give stops nothing.
async function readChoicesIfAny(api: OpencodeServerApi, directory: string): Promise<MessageChoices> {
  try {
    return await readChoices(api, directory);
  } catch (error) {
    console.warn('Could not read the agents and the commands of OpenCode:', error);
    return EMPTY_CONVERSATION.choices;
  }
}

async function readConversation(
  api: OpencodeServerApi,
  { id: sessionID, agent, location, cost }: SessionInfo,
  messages: readonly SessionMessageInfo[],
): Promise<Omit<Conversation, 'choices'>> {
  const inbox = await api.session.inbox.list({ sessionID });
  return {
    entries: describeSessionMessages(messages, { sessionID, directory: location.directory }),
    waitingMessages: listWaitingMessages(inbox),
    // The server has just started, so nothing runs in it, and nothing waits for the user.
    requests: [],
    isWorking: false,
    lastRun: null,
    workingSubAgentIds: [],
    todoList: describeTodoList(messages),
    usage: describeUsage(messages, cost),
    agentId: agent ?? DEFAULT_AGENT_ID,
  };
}

async function readContextLimits(api: OpencodeServerApi, directory: string): Promise<Map<string, number>> {
  const { data } = await api.model.list({ location: { directory } });
  return new Map(data.map(({ providerID, id, limit }) => [buildModelKey({ providerID, id }), limit.context]));
}

function listMessages(api: OpencodeServerApi, sessionID: string): Promise<SessionMessageInfo[]> {
  return readPages((cursor) =>
    api.message.list({ sessionID, limit: PAGE_SIZE, ...(cursor === undefined ? { order: 'asc' } : { cursor }) }),
  );
}

function isOneOf<Type extends OpenCodeEvent['type']>(
  types: readonly Type[],
  event: OpenCodeEvent,
): event is Extract<OpenCodeEvent, { type: Type }> {
  return (types as readonly string[]).includes(event.type);
}
