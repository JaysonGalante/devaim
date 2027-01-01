import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import type { OpenCodeEvent, SessionInboxInfo, SessionInfo, SessionMessageInfo } from '@opencode/client';
import type { SessionModel } from '#main/agents/domain/session-model.ts';
import type { AgentHandlers, AgentHarness, AgentLaunch, RunningAgent } from '#main/conversations/application/ports.ts';
import type { AgentMessage } from '#main/conversations/domain/agent-message.ts';
import { DEVAIM_TERMINAL_OWNER_ENV, endOwnedProcesses } from '#main/shared/infrastructure/process-groups.ts';
import { waitAtMost } from '#main/shared/infrastructure/wait-at-most.ts';
import type {
  Conversation,
  ConversationChange,
  FoundFile,
  MessageChoices,
  PermissionAnswer,
  PlanResultReference,
  QuestionAnswers,
} from '#shared/contract';
import { DEFAULT_AGENT_ID, EMPTY_CONVERSATION, hasQueuedImplementation } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import {
  CONVERSATION_EVENT_TYPES,
  type ConversationFollower,
  createConversationFollower,
  describeSessionMessages,
  isEventOfType,
  listWaitingMessages,
} from './opencode-conversation.ts';
import { CHOICE_EVENT_TYPES, readChoices } from './opencode-choices.ts';
import type { OpencodeDatabaseGate } from './opencode-database-gate.ts';
import { followImplementationRouting } from './opencode-implementation.ts';
import { followImplementationExecutions } from './opencode-implementation-state.ts';
import { createCommandRunner } from './opencode-command-runner.ts';
import { readMedia } from './opencode-media.ts';
import { checkMessageFiles } from './opencode-message-files.ts';
import { PAGE_SIZE, readPages } from './opencode-pages.ts';
import { buildPrompt, implementationMessageId } from './opencode-prompt.ts';
import { type OpencodeServerApi, REQUEST_TIMEOUT_MS, startOpencodeServerSession, waitForPlugins } from './opencode-server.ts';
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

const LOCATION_EVENT_TYPES = ['session.created', 'session.moved', 'config.updated'] as const;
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
  inheritedEnvironment,
  eventsTimeoutMs = REQUEST_TIMEOUT_MS,
  stopTimeoutMs = STOP_TIMEOUT_MS,
}: {
  binaryPath: string;
  environment: () => Record<string, string>;
  databaseGate: OpencodeDatabaseGate;
  inheritedEnvironment?: NodeJS.ProcessEnv;
  // How long devaim waits for OpenCode to start to send its events.
  eventsTimeoutMs?: number;
  // How long the agent has to stop.
  stopTimeoutMs?: number;
}): AgentHarness {
  return { start };

  async function start({ directory, sessionId, configContent, queuedPlanResults, selectModel }: AgentLaunch, handlers: AgentHandlers) {
    const env = { ...environment(), OPENCODE_CONFIG_CONTENT: configContent };
    const server = await startAgentServer({ binaryPath, cwd: directory, env, databaseGate, inheritedEnvironment });
    try {
      if (selectModel) await selectInitialModel(server.api, sessionId, selectModel);
      return await runAgent(server, { sessionId, eventsTimeoutMs, stopTimeoutMs, queuedPlanResults }, handlers);
    } catch (error) {
      await server.end();
      throw error;
    }
  }
}

async function selectInitialModel(api: OpencodeServerApi, sessionID: string, selection: NonNullable<AgentLaunch['selectModel']>) {
  if (selection !== 'default') return api.session.switchModel({ sessionID, model: selection });
  await waitForPlugins(api);
  const { data: model } = await api.model.default();
  if (model) await api.session.switchModel({ sessionID, model: { providerID: model.providerID, id: model.id } });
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
  {
    sessionId,
    eventsTimeoutMs,
    stopTimeoutMs,
    queuedPlanResults = [],
  }: { sessionId: string; eventsTimeoutMs: number; stopTimeoutMs: number; queuedPlanResults?: readonly PlanResultReference[] },
  { onChange, onMove, onEnd, onPlanResult }: AgentHandlers,
): Promise<RunningAgent> {
  await discardRecoveredResults(api, queuedPlanResults);
  for (const result of queuedPlanResults) onPlanResult?.(result, false);
  const events = await openEvents(api, eventsTimeoutMs);
  const session = await api.session.get({ sessionID: sessionId });
  // The agent goes on where it was, which can be another worktree than the one of the project.
  let { directory } = session.location;
  const [choices, sessionMessages, inbox, agentId] = await Promise.all([
    readChoicesIfAny(api, directory),
    listMessages(api, sessionId),
    api.session.inbox.list({ sessionID: sessionId }),
    // History stays readable even when the session's last worktree and its config are gone.
    readEffectiveAgent(api, session).catch(() => DEFAULT_AGENT_ID),
  ]);
  const conversation = { ...readConversation(session, sessionMessages, inbox), choices, agentId };
  let isClosed = false;
  const tell = (change: ConversationChange) => {
    if (!isClosed) onChange(change);
  };
  const recordPlanResult = (result: PlanResultReference, isQueued: boolean) => {
    if (!isClosed) onPlanResult?.(result, isQueued);
  };
  const executions = followImplementationExecutions(
    sessionId,
    inbox,
    (implementationId, state) => tell({ kind: 'implementation-changed', implementationId, state }),
    recordPlanResult,
  );
  const warnOfResult = (error: unknown) => {
    if (!isClosed) console.warn('Could not remove a result of a stopped implementation:', error);
  };
  let discardingResults: Promise<void> | null = null;
  const discardPlanResults = () =>
    (discardingResults ??= executions
      .discardStoppedResults((result) => cancelPlanResult(api, result))
      .finally(() => (discardingResults = null)));
  const retireActiveImplementation = () => {
    executions.stopActiveAttempts();
    return discardPlanResults();
  };
  // A failed cancellation keeps its inbox ID so the next input can retry before waking the server.
  const finishPlanResultCleanup = async () => {
    while (discardingResults || executions.hasStoppedResults()) await discardPlanResults();
  };
  let agentRead = 0;
  const refreshAgent = () => {
    const read = ++agentRead;
    api.session
      .get({ sessionID: sessionId })
      .then((current) => readEffectiveAgent(api, current))
      .then(
        (agentId) => {
          if (read === agentRead) tell({ kind: 'agent-switched', agentId });
        },
        (error) => {
          if (!isClosed) console.warn('Could not read the agent selection of OpenCode:', error);
        },
      );
  };
  const requests = createRequestFollower();
  let reportedWork = false;
  const tellWork = (isWorking: boolean) => {
    if (isWorking === reportedWork) return;
    reportedWork = isWorking;
    tell({ kind: 'work-changed', isWorking, at: new Date().toISOString() });
  };
  const work = createWorkFollower((isWorking) => {
    if (isWorking || !executions.hasPendingResults()) tellWork(isWorking);
    // Refusing a permission or a question can leave the result of earlier work in an idle inbox.
    else
      void retireActiveImplementation()
        .catch(warnOfResult)
        .finally(() => tellWork(work.isWorking()));
  });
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
  const implementation = followImplementationRouting(
    api,
    sessionId,
    hasQueuedImplementation(conversation.waitingMessages),
    executions.isActive,
    executions.isAwaitingDelivery,
  );
  const changeRoute = async (change: () => Promise<void>) => {
    await finishPlanResultCleanup();
    await implementation.changeRoute(change);
  };
  const move = (nextDirectory: string) => {
    directory = nextDirectory;
    refreshChoices();
    if (!isClosed) onMove(directory);
  };
  // Gives the agent something to work on, once its files are checked.
  const give = async (
    { files = [], request }: Pick<AgentMessage, 'files' | 'request'>,
    send: () => Promise<unknown>,
    beforeSend?: () => void,
  ) => {
    await checkMessageFiles(files, directory);
    try {
      await finishPlanResultCleanup();
      // What joins a command that still works has its model.
      if (!work.isWorking()) await command.restoreModel();
      if (request?.kind === 'implement-plan') await selectBuildForImplementation(api, sessionId);
      if (isClosed) throw new UserFacingError('errors.agents.agentEnded');
      beforeSend?.();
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
  void followEvents(events, followAgentEvent).then(() => handleEnd('it sends no more events'), handleEnd);
  // The conversation opens without them.
  usage.complete().catch(warnOfUsage);

  return {
    conversation,
    send,
    // A configured command can select its own agent.
    runCommand: (asked) => changeRoute(() => give(asked, () => command.run(asked, directory))),
    switchAgent,
    findFiles,
    readMedia: (mediaId) => readMedia(api, sessionId, mediaId),
    readSubAgent,
    switchModel,
    takeBack: (messageId) => api.session.inbox.cancel({ sessionID: sessionId, inboxID: messageId }),
    cancelImplementation: implementation.cancel,
    stop,
    answerPermission,
    answerQuestions,
    close,
  };

  function followAgentEvent(event: OpenCodeEvent): void {
    if (executions.follow(event)) {
      void finishPlanResultCleanup().catch(warnOfResult);
      return;
    }
    if (event.type === 'session.inbox.enqueued' && event.data.item.type === 'synthetic') {
      const { sessionID, inboxID } = event.data;
      if (executions.ownsResult(inboxID)) work.expectImplementationStart(sessionID);
      else work.expectStart(sessionID);
    }
    if (event.type === 'session.agent.selected' && event.data.sessionID === sessionId) ++agentRead;
    if (event.type === 'config.updated' || (event.type === 'session.moved' && event.data.sessionID === sessionId)) refreshAgent();
    handle(event);
  }

  function send(message: AgentMessage, beforeSend?: () => void): Promise<void> {
    const prompt = () => api.session.prompt({ sessionID: sessionId, ...buildPrompt(message, directory) });
    const { request } = message;
    if (request?.kind !== 'implement-plan') return give(message, prompt, beforeSend);
    const sendPlan = () => queueImplementationPrompt(request.implementationId, prompt);
    return implementation.send(() => give(message, sendPlan, beforeSend));
  }

  async function queueImplementationPrompt(implementationId: string, prompt: () => Promise<unknown>): Promise<unknown> {
    const inboxID = implementationMessageId(implementationId);
    // Hold the Build route even if the prompt is accepted before its inbox event reaches devaim.
    executions.expectDelivery(inboxID, implementationId);
    try {
      return await prompt();
    } catch (error) {
      executions.forgetExpectedDelivery(inboxID);
      throw error;
    }
  }

  async function switchAgent(agentId: string): Promise<void> {
    const change = () => api.session.switchAgent({ sessionID: sessionId, agent: agentId });
    await (agentId === DEFAULT_AGENT_ID ? change() : changeRoute(change));
  }

  async function findFiles(query: string): Promise<FoundFile[]> {
    const { data } = await api.file.find({ location: { directory }, query, limit: FOUND_FILES_LIMIT });
    const found = data.filter(({ path }) => path !== PROJECT_FOLDER && hasLettersInOrder(path, query));
    return found.map(({ type, path }) => ({ kind: type === 'directory' ? 'folder' : 'file', path }));
  }

  async function readSubAgent(subAgentId: string) {
    const { location } = await fetchSubAgentSession(api, subAgentId, sessionId);
    const place = { sessionID: subAgentId, directory: location.directory };
    return describeSessionMessages(await listMessages(api, subAgentId), place);
  }

  async function switchModel(model: SessionModel): Promise<void> {
    command.noteModel(model);
    await api.session.switchModel({ sessionID: sessionId, model });
  }

  async function stop(): Promise<void> {
    command.stop();
    await stopWork(api, work, { sessionId, timeoutMs: stopTimeoutMs });
    await retireActiveImplementation();
  }

  async function answerPermission(requestId: string, answer: PermissionAnswer): Promise<void> {
    const { sessionId: sessionID } = findRequest(requests, requestId);
    const reply = () => api.permission.reply({ sessionID, requestID: requestId, ...describePermissionAnswer(answer) });
    if (answer.kind === 'denied' && answer.reason === null) await refuse(api, work, sessionID, reply);
    else await reply();
  }

  async function answerQuestions(requestId: string, answers: QuestionAnswers | null): Promise<void> {
    const { sessionId: sessionID, fields } = findRequest(requests, requestId);
    const form = { sessionID, formID: requestId };
    if (answers) await api.session.form.reply({ ...form, answer: buildFormAnswer(fields, answers) });
    else await refuse(api, work, sessionID, () => api.session.form.cancel(form));
  }

  function close(): Promise<void> {
    isClosed = true;
    return end();
  }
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
      ...LOCATION_EVENT_TYPES,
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
    if (isEventOfType(CONVERSATION_EVENT_TYPES, event) && event.data.sessionID === sessionId) {
      const change = messages.follow(event);
      if (change) onChange(change);
    }
    if (isEventOfType([...REQUEST_EVENT_TYPES, ...WORK_EVENT_TYPES], event)) requests.follow(event).forEach(onChange);
    if (isEventOfType(WORK_EVENT_TYPES, event)) {
      work.follow(event);
      const workingSubAgentIds = work.listWorkingSessions().filter((id) => id !== sessionId);
      if (event.data.sessionID !== sessionId) onChange({ kind: 'sub-agents-changed', workingSubAgentIds });
    }
    if (isEventOfType(USAGE_EVENT_TYPES, event)) usage.follow(event);
    if (isEventOfType(CHOICE_EVENT_TYPES, event)) onOtherChoices();
    if (event.type === 'session.moved' && event.data.sessionID === sessionId) onMove(event.data.location.directory);
  };
}

async function discardRecoveredResults(api: OpencodeServerApi, recovered: readonly PlanResultReference[]): Promise<void> {
  const recipients = Map.groupBy(recovered, ({ sessionId }) => sessionId);
  await Promise.all(
    [...recipients].map(async ([sessionID, results]) => {
      try {
        const inbox = await api.session.inbox.list({ sessionID });
        const pending = new Set(inbox.filter(({ type }) => type === 'synthetic').map(({ id }) => id));
        await Promise.all(results.filter(({ inboxId }) => pending.has(inboxId)).map((result) => cancelPlanResult(api, result)));
      } catch (error) {
        if (!(error instanceof UserFacingError && error.text.key === 'errors.agents.conversationGone')) throw error;
      }
    }),
  );
}

function cancelPlanResult(api: OpencodeServerApi, { sessionId: sessionID, inboxId: inboxID }: PlanResultReference): Promise<void> {
  return api.session.inbox.cancel({ sessionID, inboxID });
}

async function selectBuildForImplementation(api: OpencodeServerApi, sessionID: string): Promise<void> {
  const session = await api.session.get({ sessionID });
  if ((await readEffectiveAgent(api, session)) !== DEFAULT_AGENT_ID) throw new UserFacingError('errors.agents.planNeedsBuild');
  // Keep the accepted selection even if the configured default changes before inbox delivery.
  if (session.agent === undefined) await api.session.switchAgent({ sessionID, agent: DEFAULT_AGENT_ID });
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

function readConversation(
  { id: sessionID, location, cost }: SessionInfo,
  messages: readonly SessionMessageInfo[],
  inbox: readonly SessionInboxInfo[],
): Omit<Conversation, 'choices' | 'agentId'> {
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
  };
}

async function readEffectiveAgent(api: OpencodeServerApi, { agent, location: { directory } }: SessionInfo): Promise<string> {
  if (agent !== undefined) return agent;
  const documents = await api.config.get({ location: { directory } });
  for (const entry of documents.toReversed()) {
    if (entry.type === 'document' && entry.info.default_agent !== undefined) return entry.info.default_agent;
  }
  return DEFAULT_AGENT_ID;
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
