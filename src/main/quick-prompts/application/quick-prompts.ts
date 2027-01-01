import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { buildAgentLanguageInstruction } from '#main/agents/domain/agent-instructions.ts';
import { isVariantOffered } from '#main/agents/domain/model-catalog.ts';
import type { AgentHandlers, RunningAgent } from '#main/conversations/application/ports.ts';
import { buildDeliveryMessageId } from '#main/conversations/domain/agent-message.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { Collection } from '#main/shared/infrastructure/json-collection.ts';
import type {
  Conversation,
  ConversationChange,
  ModelInfo,
  PermissionAnswer,
  QuickPromptContext,
  QuickPromptContextChoice,
  QuickPromptFile,
  QuickPromptSettings,
  QuickPromptSummary,
  QuickPromptView,
  Settings,
} from '#shared/contract';
import { EMPTY_CONVERSATION, applyConversationChange } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { rawText, text } from '#shared/i18n/text.ts';
import { renderEnglish } from '#shared/i18n/render-text.ts';
import { buildPromptHandoff } from '../domain/prompt-handoff.ts';
import { restoreInterruptedAnswers } from '../domain/prompt-transcript.ts';
import { PROMPT_READ_TOOL, type PromptOffer, type PromptToolCall } from '../domain/prompt-tools.ts';
import type { PromptAgent } from './prompt-agent.ts';
import {
  NO_PROMPT_CONTEXT,
  type PromptTurnContext,
  choosePromptContext,
  describeProjectContext,
  describePromptSource,
  findPromptRepository,
  isPromptContextAvailable,
  openPromptContext,
} from './prompt-context.ts';
import { type PromptReads, type TurnReads, findLinkedTickets, readPromptInformation } from './prompt-reads.ts';

interface StoredPrompt extends QuickPromptSummary {
  sessionId: string | null;
  // Written before deleting the agent session. A crash or failed local removal must not resume a deleted session.
  deletionPending?: boolean;
  conversation: Conversation;
  offer: PromptOffer | null;
  citations: Record<string, QuickPromptFile>;
}

interface ActiveTurn extends TurnReads {
  deliveryId: string;
  submissionId: string | null;
  settings: QuickPromptSettings;
  message: string;
  accepted: boolean;
}

type ProviderSwitches = Pick<Settings, 'areFreeModelsEnabled' | 'disabledProviderIds'>;
type LaunchSettings = QuickPromptSettings & ProviderSwitches;

interface PromptState {
  record: StoredPrompt;
  isStored: boolean;
  hasSaveError: boolean;
  version: number;
  agent: RunningAgent | null;
  agentSettings: LaunchSettings | null;
  turn: ActiveTurn | null;
  acceptedSubmissionId: string | null;
  sending: { controller: AbortController; result: Promise<QuickPromptView | null> } | null;
  stopping: Promise<void> | null;
  configuring: number;
  deleting: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  closing: Promise<void> | null;
  launch: symbol | null;
  unavailableContext: QuickPromptContext | null;
}

type ContextDependencies = Parameters<typeof choosePromptContext>[0];

interface Dependencies extends Omit<ContextDependencies, 'files'>, Omit<PromptReads, 'files'> {
  records: Collection<StoredPrompt>;
  runner: PromptAgent;
  files: ContextDependencies['files'] & PromptReads['files'];
  confirmation: Confirmation;
  changed(id: string, view: QuickPromptView | null): void;
}

const SEND_LIMIT = 48_000;
const STREAM_FRAME_MS = 40;
const IDLE_AGENT_MS = 15_000;

export function createQuickPrompts(dependencies: Dependencies) {
  const { records, runner } = dependencies;
  const states = new Map<string, PromptState>();
  const clock = () => new Date().toISOString();
  let version = 0;
  let closed = false;

  return {
    list,
    read,
    handoff,
    create,
    choose,
    settings: updateSettings,
    retrySave,
    listModels: runner.listModels,
    clearStaleVariants,
    send,
    stop,
    answer,
    file,
    remove,
    closeAll,
  };

  function list(): QuickPromptSummary[] {
    const prompts = currentRecords().filter(isInHistory).map(summarize);
    return prompts.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
  }

  // An accepted prompt can be newer than its last successful write, or still waiting for its first one.
  function currentRecords(): StoredPrompt[] {
    const prompts = new Map(records.fetchAll().map((record) => [record.id, record]));
    for (const [id, state] of states) {
      if (!state.deleting) prompts.set(id, state.record);
      else prompts.delete(id);
    }
    return [...prompts.values()];
  }

  function read(id: string): QuickPromptView {
    return view(get(id));
  }

  function handoff(id: string) {
    const state = get(id);
    if (!isInHistory(state.record) || isBusy(state)) throw new UserFacingError('errors.quickPrompts.busy');
    const { context, conversation } = state.record;
    const repositoryId = findPromptRepository(dependencies, context)?.id ?? null;
    const folderId =
      context.kind === 'project' && dependencies.projects.has(context.projectId)
        ? dependencies.projects.fetch(context.projectId).folderId
        : null;
    return buildPromptHandoff(summarize(state.record), conversation.entries, repositoryId, folderId);
  }

  function create(originProjectId: string | null): QuickPromptView {
    const { quickPromptAgent, defaultModel, defaultVariant, quickPromptAutoMode } = dependencies.settings.fetch();
    const id = randomUUID();
    const origin = originProjectId && dependencies.projects.has(originProjectId) ? dependencies.projects.fetch(originProjectId) : null;
    const record: StoredPrompt = {
      id,
      title: null,
      updatedAt: clock(),
      originProjectId,
      context: origin ? describeProjectContext(origin) : NO_PROMPT_CONTEXT,
      settings: { ...(quickPromptAgent ?? { model: defaultModel, variant: defaultVariant }), isAutoMode: quickPromptAutoMode },
      sessionId: null,
      conversation: EMPTY_CONVERSATION,
      offer: null,
      citations: {},
    };
    const state = createState(record, false);
    states.set(id, state);
    return view(state);
  }

  async function choose(id: string, choice: QuickPromptContextChoice): Promise<QuickPromptView> {
    const state = get(id);
    const number = ++state.configuring;
    const context = await choosePromptContext(dependencies, choice);
    if (state.deleting) throw new UserFacingError('errors.quickPrompts.gone');
    if (number !== state.configuring) return view(state);
    state.record.context = context;
    state.unavailableContext = null;
    save(state);
    return announce(state);
  }

  function updateSettings(id: string, { model, variant, isAutoMode }: QuickPromptSettings): QuickPromptView {
    const state = get(id);
    state.record.settings = { model, variant, isAutoMode: isAutoMode === true };
    save(state);
    return announce(state);
  }

  function clearStaleVariants(models: ModelInfo[]): void {
    for (const { id, settings } of currentRecords()) {
      if (settings.model && !isVariantOffered(models, settings.model, settings.variant)) {
        updateSettings(id, { ...settings, variant: null });
      }
    }
  }

  async function send(id: string, message: string, submissionId: string | null = null): Promise<QuickPromptView | null> {
    const state = get(id);
    if (state.record.deletionPending) throw new UserFacingError('errors.quickPrompts.deletionPending');
    const trimmed = message.trim();
    if (!trimmed) throw new UserFacingError('errors.quickPrompts.messageMissing');
    if (message.length > SEND_LIMIT) throw new UserFacingError('errors.quickPrompts.messageTooLong', { limit: SEND_LIMIT });
    if (isBusy(state)) throw new UserFacingError('errors.quickPrompts.busy');
    cancelRetirement(state);
    const controller = new AbortController();
    const result = sendTurn(state, trimmed, submissionId, controller.signal).finally(() => {
      state.sending = null;
      if (!state.turn) announce(state);
      retireOnceIdle(state);
    });
    state.sending = { controller, result };
    return result;
  }

  async function stop(id: string): Promise<void> {
    const state = get(id);
    state.sending?.controller.abort();
    if (state.stopping) return state.stopping;
    if (!state.turn) return;
    state.stopping = stopTurn(state, state.turn).finally(() => {
      state.stopping = null;
      announce(state);
      retireOnceIdle(state);
    });
    return state.stopping;
  }

  async function stopTurn(state: PromptState, turn: ActiveTurn): Promise<void> {
    const messageId = questionId(turn);
    if (isDelivered(state, turn)) await state.agent?.stop().catch(reportAgentFailure);
    // Close the dispatcher before cancelling anything it may have queued after its send response was lost.
    await closeAgent(state);
    await state.sending?.result.catch(() => {});
    await removeQueuedQuestion(state, messageId);
    state.turn = null;
    save(state);
  }

  async function removeQueuedQuestion(state: PromptState, messageId: string): Promise<void> {
    const { sessionId } = state.record;
    if (sessionId) await runner.cancelQueuedQuestion(sessionId, messageId);
    state.record.conversation = applyConversationChange(state.record.conversation, { kind: 'message-taken-back', messageId });
  }

  async function answer(id: string, requestId: string, reply: PermissionAnswer): Promise<void> {
    const { agent, record } = get(id);
    const request = record.conversation.requests.find((item) => item.id === requestId);
    if (!agent || request?.kind !== 'permission' || request.action !== PROMPT_READ_TOOL) return;
    await agent.answerPermission(requestId, reply.kind === 'always' ? { kind: 'once' } : reply);
  }

  function file(id: string, citation: string): QuickPromptFile | null {
    const state = get(id);
    const { citations } = state.record;
    if (!Object.hasOwn(citations, citation)) return null;
    return citations[citation] ?? null;
  }

  async function remove(id: string): Promise<boolean> {
    const state = get(id);
    const confirmed = await dependencies.confirmation.confirm({
      message:
        state.record.title === null
          ? text('quickPrompts.delete.draft')
          : text('quickPrompts.delete.confirm', { title: rawText(state.record.title) }),
      confirmLabel: text('common.delete'),
    });
    if (!confirmed || state.deleting || !states.has(id)) return false;
    state.deleting = true;
    try {
      await state.stopping?.catch(() => {});
      await state.sending?.result.catch(() => {});
      await closeAgent(state);
      await deleteStoredPrompt(state);
    } catch (error) {
      recoverFailedDeletion(state);
      throw error;
    }
    if (state.timer) clearTimeout(state.timer);
    states.delete(id);
    dependencies.changed(id, null);
    return true;
  }

  async function deleteStoredPrompt(state: PromptState): Promise<void> {
    const { record, isStored } = state;
    if (record.sessionId) {
      if (isStored && !record.deletionPending) {
        records.update(record.id, { ...record, deletionPending: true });
        state.hasSaveError = false;
      }
      await removeAgentSession(record.sessionId);
      record.deletionPending = true;
    }
    if (isStored) records.remove(record.id);
  }

  function recoverFailedDeletion(state: PromptState): void {
    state.deleting = false;
    state.turn = null;
    // The dispatcher is closed. A new launch clears any unread question before resuming.
    state.record.conversation = { ...state.record.conversation, waitingMessages: [] };
    if (!state.record.deletionPending) {
      // Undo the checkpoint only if we still have the agent session.
      state.record.deletionPending = false;
      save(state);
    }
    announce(state);
  }

  async function closeAll(): Promise<void> {
    closed = true;
    await Promise.allSettled([...states.values()].map(shutDownPrompt));
    await runner.close();
  }

  async function shutDownPrompt(state: PromptState): Promise<void> {
    await state.stopping?.catch(() => {});
    await state.sending?.result.catch(() => {});
    try {
      await closeAgent(state);
      if (isInHistory(state.record)) {
        if (state.turn) await removeQueuedQuestion(state, questionId(state.turn));
      } else if (state.record.sessionId) await removeAgentSession(state.record.sessionId);
    } finally {
      if (state.timer) clearTimeout(state.timer);
      save(state);
    }
  }

  async function removeAgentSession(id: string): Promise<void> {
    try {
      await runner.removeSession(id);
    } catch (error) {
      if (!(error instanceof UserFacingError && error.text.key === 'errors.agents.conversationGone')) throw error;
    }
  }

  function retireOnceIdle(state: PromptState): void {
    if (closed || state.deleting || !state.agent || isBusy(state)) return;
    state.idleTimer ??= setTimeout(() => {
      state.idleTimer = null;
      if (!isBusy(state)) void closeAgent(state).catch(reportAgentFailure);
    }, IDLE_AGENT_MS).unref();
  }

  function get(id: string): PromptState {
    const active = states.get(id);
    if (active && !active.deleting) return active;
    if (active || !records.has(id)) throw new UserFacingError('errors.quickPrompts.gone');
    const record = records.fetch(id);
    // After a crash the last saved turn is the last known time of work, not the time the app opens again.
    const state = createState({ ...record, conversation: atRest(record.conversation, record.updatedAt) }, true);
    states.set(id, state);
    return state;
  }

  function view(state: PromptState): QuickPromptView {
    const context = state.turn?.context;
    return {
      prompt: summarize(state.record),
      conversation: state.record.conversation,
      offer: state.record.offer,
      isInHistory: isInHistory(state.record),
      hasSaveError: state.hasSaveError,
      isDeletionPending: state.record.deletionPending ?? false,
      isContextAvailable: state.unavailableContext !== state.record.context && isPromptContextAvailable(dependencies, state.record.context),
      hasPendingQuestion: state.sending !== null || state.turn !== null || state.stopping !== null,
      acceptedSubmissionId: state.acceptedSubmissionId,
      activeContextLabel: describePromptSource(context),
      revision: state.version,
    };
  }

  function announce(state: PromptState): QuickPromptView {
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    state.version = ++version;
    const snapshot = view(state);
    if (!closed && !state.deleting) dependencies.changed(state.record.id, snapshot);
    return snapshot;
  }

  function save(state: PromptState): void {
    const { record } = state;
    if (!isInHistory(record) || state.deleting) return;
    // A write failure must not interrupt the agent's event stream or keep the window waiting for an answer.
    try {
      if (state.isStored) records.update(record.id, record);
      else records.insert(record);
      state.isStored = true;
      state.hasSaveError = false;
    } catch {
      state.hasSaveError = true;
    }
  }

  function retrySave(id: string): QuickPromptView {
    const state = get(id);
    if (state.hasSaveError) save(state);
    return announce(state);
  }

  function follow(state: PromptState, change: ConversationChange): void {
    if (state.deleting) return;
    if (change.kind === 'request-asked' && change.request.kind === 'permission') {
      const { action, id } = change.request;
      if (action !== PROMPT_READ_TOOL) {
        void state.agent?.answerPermission(id, { kind: 'denied', reason: null }).catch(reportAgentFailure);
        return;
      }
      const turn = state.turn;
      if (turn?.settings.isAutoMode && state.agent) {
        void state.agent.answerPermission(id, { kind: 'once' }).catch(() => {
          if (state.turn === turn) updateConversation(state, change);
        });
        return;
      }
    }
    updateConversation(state, change);
  }

  function updateConversation(state: PromptState, change: ConversationChange) {
    if (state.deleting) return;
    state.record.conversation = applyConversationChange(state.record.conversation, change);
    const turn = state.turn;
    if (turn && change.kind === 'message-sent' && change.message.id === questionId(turn)) {
      acceptTurn(state, turn);
    }
    if (change.kind === 'message-read') save(state);
    if (change.kind === 'work-changed' && !change.isWorking) {
      if (turn && isDelivered(state, turn)) state.turn = null;
      save(state);
      announce(state);
      retireOnceIdle(state);
    } else {
      state.timer ??= setTimeout(() => announce(state), STREAM_FRAME_MS);
    }
  }

  async function readTool(state: PromptState, call: PromptToolCall): Promise<string> {
    const turn = state.turn;
    if (!turn || closed || state.deleting || state.stopping) return 'This prompt has no active turn.';
    if (call.kind === 'offer') {
      state.record.offer = call.offer;
      announce(state);
      return 'Offer shown. Wait for the user to choose it.';
    }
    try {
      return await readPromptInformation(dependencies, turn, call.operation, call.value, (id, file) => {
        if (state.turn !== turn || state.deleting) return;
        state.record.citations[id] = file;
      });
    } catch (error) {
      return error instanceof UserFacingError ? renderEnglish(error.text) : 'The requested source could not be read.';
    }
  }

  async function prepareAgent(state: PromptState, settings: LaunchSettings): Promise<RunningAgent> {
    if (state.agent && canReuseAgent(state.agentSettings, settings)) return state.agent;
    await closeAgent(state);
    const launch = Symbol();
    state.launch = launch;
    const handlers: AgentHandlers = {
      onChange(change) {
        if (state.launch === launch) follow(state, change);
      },
      onMove() {
        if (state.launch !== launch) return;
        state.turn = null;
        void closeAgent(state)
          .then(() => {
            save(state);
            announce(state);
          })
          .catch(reportAgentFailure);
      },
      onEnd() {
        if (state.launch !== launch) return;
        state.launch = null;
        cancelRetirement(state);
        if (state.turn && isDelivered(state, state.turn)) state.turn = null;
        state.agent = null;
        state.record.conversation = atRest(state.record.conversation);
        save(state);
        announce(state);
      },
    };
    const { sessionId, agent } = await runner.start(
      { sessionId: state.record.sessionId, settings, runTool: (call) => readTool(state, call) },
      handlers,
    );
    state.record.sessionId = sessionId;
    if (state.launch !== launch) {
      await agent.close();
      throw new UserFacingError('errors.agents.agentEnded');
    }
    state.agent = agent;
    state.agentSettings = settings;
    state.record.conversation = resumeConversation(state.record.conversation, agent.conversation);
    return agent;
  }

  async function sendTurn(
    state: PromptState,
    message: string,
    submissionId: string | null,
    signal: AbortSignal,
  ): Promise<QuickPromptView | null> {
    const settings = { ...state.record.settings };
    const { agentLanguage, areFreeModelsEnabled, disabledProviderIds } = dependencies.settings.fetch();
    const context = await checkContext(state);
    if (signal.aborted) return null;
    const agent = await prepareAgent(state, { ...settings, areFreeModelsEnabled, disabledProviderIds });
    if (signal.aborted) return null;
    if (state.deleting || closed) throw new UserFacingError('errors.quickPrompts.gone');
    const writtenLinks = state.record.conversation.entries.flatMap((entry) =>
      entry.kind === 'user-message' ? findLinkedTickets(entry.text) : [],
    );
    const deliveryId = randomUUID();
    const turn: ActiveTurn = {
      deliveryId,
      submissionId,
      context,
      settings,
      linkedTickets: [...writtenLinks, ...findLinkedTickets(message)],
      pages: new Map(),
      message,
      accepted: false,
    };
    function beginTurn(): void {
      signal.throwIfAborted();
      if (state.deleting || closed) throw new UserFacingError('errors.quickPrompts.gone');
      state.turn = turn;
      state.record.offer = null;
    }

    try {
      await agent.send({ text: formatMessage(message, context, agentLanguage), writtenText: message, deliveryId }, beginTurn);
    } catch (error) {
      if (!turn.accepted && signal.aborted) return null;
      // An unconfirmed delivery stays stoppable until it is read or the inbox confirms cancellation.
      if (!turn.accepted) {
        if (state.turn === turn) announce(state);
        throw error;
      }
    }
    acceptTurn(state, turn);
    return announce(state);
  }

  function acceptTurn(state: PromptState, turn: ActiveTurn): void {
    if (turn.accepted) return;
    state.record.title ??= buildTitle(turn.message);
    state.record.updatedAt = clock();
    turn.accepted = true;
    state.acceptedSubmissionId = turn.submissionId;
    save(state);
  }

  async function checkContext(state: PromptState): Promise<PromptTurnContext> {
    const selected = state.record.context;
    try {
      return await openPromptContext(dependencies, selected);
    } catch (error) {
      if (state.record.context === selected) {
        state.unavailableContext = selected;
        announce(state);
      }
      throw error;
    }
  }
}

function isInHistory(record: StoredPrompt): boolean {
  return record.title !== null;
}

function isBusy({ sending, stopping, turn, record }: PromptState): boolean {
  return sending !== null || stopping !== null || turn !== null || record.conversation.isWorking;
}

function createState(record: StoredPrompt, isStored: boolean): PromptState {
  return {
    record,
    isStored,
    hasSaveError: false,
    version: 0,
    agent: null,
    agentSettings: null,
    turn: null,
    acceptedSubmissionId: null,
    sending: null,
    stopping: null,
    configuring: 0,
    deleting: false,
    timer: null,
    idleTimer: null,
    closing: null,
    launch: null,
    unavailableContext: null,
  };
}

function summarize({ id, title, originProjectId, settings, context, updatedAt }: StoredPrompt): QuickPromptSummary {
  return { id, title, originProjectId, settings, context, updatedAt };
}

function canReuseAgent(previous: LaunchSettings | null, next: LaunchSettings): boolean {
  return (
    previous !== null &&
    previous.model === next.model &&
    previous.variant === next.variant &&
    previous.areFreeModelsEnabled === next.areFreeModelsEnabled &&
    isDeepStrictEqual(previous.disabledProviderIds, next.disabledProviderIds)
  );
}

function questionId({ deliveryId }: ActiveTurn): string {
  return buildDeliveryMessageId(deliveryId);
}

function isDelivered(state: PromptState, turn: ActiveTurn): boolean {
  const id = questionId(turn);
  return state.record.conversation.entries.some((entry) => entry.kind === 'user-message' && entry.id === id);
}

function cancelRetirement(state: PromptState): void {
  if (state.idleTimer) clearTimeout(state.idleTimer);
  state.idleTimer = null;
}

async function closeAgent(state: PromptState): Promise<void> {
  cancelRetirement(state);
  state.launch = null;
  const agent = state.agent;
  state.agent = null;
  state.record.conversation = atRest(state.record.conversation);
  if (agent) {
    state.closing = agent.close().finally(() => {
      state.closing = null;
    });
  }
  await state.closing;
}

function resumeConversation(saved: Conversation, agent: Conversation): Conversation {
  const resumed = atRest(agent);
  resumed.entries = restoreInterruptedAnswers(saved.entries, resumed.entries);
  return resumed;
}

function atRest(conversation: Conversation, at = new Date().toISOString()): Conversation {
  const idle: Conversation = { ...conversation, requests: [], isWorking: false, workingSubAgentIds: [] };
  const run = conversation.lastRun;
  if (run?.endedAt !== null) return idle;
  const ended = applyConversationChange(idle, { kind: 'work-changed', isWorking: false, at: at < run.startedAt ? run.startedAt : at });
  const last = ended.entries.at(-1);
  if (!ended.lastRun || last?.kind === 'stopped-run' || last?.kind === 'failed-run') return ended;
  return applyConversationChange(ended, { kind: 'entry-added', entry: { kind: 'stopped-run', id: randomUUID() } });
}

function buildTitle(message: string): string {
  const title = message.split(/\s+/).join(' ');
  return title.length > 78 ? `${title.slice(0, 77)}…` : title;
}

function formatMessage(message: string, context: PromptTurnContext, agentLanguage: string): string {
  const label = context.label ? JSON.stringify(context.label) : 'None';
  const instructions = [`Quick prompt context for this turn: ${label}.`, buildAgentLanguageInstruction(agentLanguage)].filter(Boolean);
  return `${instructions.join('\n')}\n\n${message}`;
}

function reportAgentFailure(error: unknown): void {
  console.warn('Could not control the agent of a quick prompt:', error);
}
