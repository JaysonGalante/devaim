import type { OpenCodeEvent, SessionInboxInfo, SessionMessageInfo } from '@opencode/client';
import { TODO_TOOL } from '#main/agents/domain/todo-tool.ts';
import type { AgentMessage } from '#main/conversations/domain/agent-message.ts';
import type {
  AgentStep,
  AgentStepPart,
  ConversationChange,
  ConversationEntry,
  DevaimRequest,
  DevaimRequestKind,
  MessageAttachment,
  ToolCall,
  UserMessage,
} from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { listFileEdits } from './opencode-edits.ts';
import { type CallPlace, describeSentMedia, listToolMedia } from './opencode-media.ts';
import { parseTodoList } from './opencode-todo-list.ts';

// The events of OpenCode that change a conversation.
export const CONVERSATION_EVENT_TYPES = [
  'session.inbox.enqueued',
  'session.inbox.delivered',
  'session.inbox.cancelled',
  'session.agent.selected',
  'session.step.started',
  'session.step.failed',
  'session.text.started',
  'session.text.delta',
  'session.text.ended',
  'session.reasoning.started',
  'session.reasoning.delta',
  'session.reasoning.ended',
  'session.tool.input.started',
  'session.tool.called',
  'session.tool.success',
  'session.tool.failed',
  'session.execution.interrupted',
  'session.execution.failed',
  'session.execution.succeeded',
  'session.compaction.ended',
] as const satisfies ReadonlyArray<OpenCodeEvent['type']>;

type ConversationEventType = (typeof CONVERSATION_EVENT_TYPES)[number];
type EventOf<Type extends ConversationEventType> = Pick<Extract<OpenCodeEvent, { type: Type }>, 'type' | 'id' | 'created' | 'data'>;
export type ConversationEvent = { [Type in ConversationEventType]: EventOf<Type> }[ConversationEventType];

export function isEventOfType<Event extends { type: OpenCodeEvent['type'] }, Type extends Event['type']>(
  types: readonly Type[],
  event: Event,
): event is Extract<Event, { type: Type }> {
  return (types as readonly Event['type'][]).includes(event.type);
}

type ToolEvent = Extract<ConversationEvent, { type: `session.tool.${string}` }>;

type UserPayload = Omit<Extract<SessionMessageInfo, { type: 'user' }>, 'id' | 'time' | 'type'>;
type AssistantMessage = Extract<SessionMessageInfo, { type: 'assistant' }>;
type AssistantContent = AssistantMessage['content'][number];
type ToolState = Extract<AssistantContent, { type: 'tool' }>['state'];
type ToolOutput = Extract<ToolState, { status: 'completed' }>['content'];

// Where the messages of a session come from, to describe them.
export interface SessionPlace {
  sessionID: string;
  // The folder where its agent works now. It can have worked in other ones before.
  directory: string;
}

// What the agent asked of a tool. OpenCode does not say it again as the tool ends.
type AskedCall = Pick<ToolCall, 'toolName' | 'input'>;

export interface ConversationFollower {
  // What the event changes in the conversation. Null for nothing.
  follow(event: ConversationEvent): ConversationChange | null;
}

// The error of a step that the user stopped: the end of the run tells it.
const STOPPED_ERROR = 'aborted';
export const SUB_AGENT_TOOL = 'subagent';
// What OpenCode writes before the work that an agent gives to its sub-agent.
const SUB_AGENT_GREETING = /^You are a subagent spawned by another session\.\n/;
// An object, so that the types ask for each kind.
type SimpleRequestKind = Exclude<DevaimRequestKind, 'implement-plan'>;
const REQUEST_KINDS: Record<SimpleRequestKind, true> = {
  start: true,
  fix: true,
  comments: true,
  'pull-request': true,
  'another-pull-request': true,
  'quick-prompt': true,
};
const UNKNOWN_CALL: AskedCall = { toolName: '', input: {} };

// Follows the events of one conversation. readDirectory gives the folder where the agent works now.
export function createConversationFollower(readDirectory: () => string): ConversationFollower {
  // The calls of the step that runs.
  const calls = new Map<string, AskedCall>();
  const findCall = (id: string) => calls.get(id) ?? UNKNOWN_CALL;
  return {
    follow(event) {
      if (event.type === 'session.step.started') calls.clear();
      if (event.type === 'session.tool.input.started') calls.set(event.data.id, { toolName: event.data.name, input: {} });
      if (event.type === 'session.tool.called') calls.set(event.data.id, { ...findCall(event.data.id), input: event.data.input });
      if (isToolEvent(event) && findCall(event.data.id).toolName === TODO_TOOL) return describeTodoEvent(event);
      return describeConversationEvent(event, { findCall, directory: readDirectory() });
    },
  };
}

// The calls that keep the to-do list do not show in the conversation: the list does.
function describeTodoEvent(event: ToolEvent): ConversationChange | null {
  const todoList = event.type === 'session.tool.called' ? parseTodoList(event.data.input) : null;
  return todoList && { kind: 'todo-list-changed', todoList };
}

function isToolEvent(event: ConversationEvent): event is ToolEvent {
  return event.type.startsWith('session.tool.');
}

function describeConversationEvent(
  event: ConversationEvent,
  { findCall, directory }: { findCall: (id: string) => AskedCall; directory: string },
): ConversationChange | null {
  const { type, data } = event;
  switch (type) {
    case 'session.inbox.enqueued':
      if (data.item.type !== 'user') return null;
      return { kind: 'message-sent', message: buildUserMessage({ sessionID: data.sessionID, messageID: data.inboxID }, data.item.payload) };
    case 'session.inbox.delivered':
      return { kind: 'message-read', messageId: data.inboxID };
    case 'session.inbox.cancelled':
      return { kind: 'message-taken-back', messageId: data.inboxID };
    case 'session.agent.selected':
      return { kind: 'agent-switched', agentId: data.agent };
    case 'session.step.started':
      return { kind: 'entry-added', entry: buildStep(data.assistantMessageID, data) };
    case 'session.step.failed': {
      const failure = describeFailure(data.error);
      return failure === null ? null : { kind: 'step-failed', stepId: data.assistantMessageID, failure };
    }
    case 'session.text.started':
      return addPart(data, { kind: 'text', id: buildTextId(data.ordinal), text: '' });
    case 'session.text.delta':
      return { kind: 'text-added', stepId: data.assistantMessageID, partId: buildTextId(data.ordinal), text: data.delta };
    case 'session.text.ended':
      return endText(event, buildTextId(data.ordinal), data);
    case 'session.reasoning.started':
      return addPart(data, {
        kind: 'thought',
        id: buildThoughtId(data.ordinal),
        text: '',
        startedAt: formatTime(event.created),
        endedAt: null,
      });
    case 'session.reasoning.delta':
      return { kind: 'text-added', stepId: data.assistantMessageID, partId: buildThoughtId(data.ordinal), text: data.delta };
    case 'session.reasoning.ended':
      return endText(event, buildThoughtId(data.ordinal), data);
    case 'session.tool.input.started':
      return addPart(data, {
        kind: 'tool-call',
        id: data.id,
        toolName: data.name,
        status: 'being-written',
        input: {},
        output: '',
        media: [],
        edits: [],
        subAgentId: null,
      });
    case 'session.tool.called':
      return changeToolCall(data, { status: 'running', input: data.input });
    case 'session.tool.success':
      return changeToolCall(data, describeDoneCall(data, { ...findCall(data.id), ...data }, directory));
    case 'session.tool.failed':
      return changeToolCall(data, { status: 'failed', output: data.error.message, media: listToolMedia(data, data.content) });
    case 'session.execution.interrupted':
      return { kind: 'entry-added', entry: { kind: 'stopped-run', id: event.id } };
    case 'session.execution.failed':
      return { kind: 'entry-added', entry: { kind: 'failed-run', id: event.id, reason: explainError(data.error) } };
    case 'session.execution.succeeded':
      return null;
    case 'session.compaction.ended':
      return { kind: 'entry-added', entry: { kind: 'summary', id: event.id } };
    default:
      throw new UnreachableCaseError(type);
  }
}

// What the messages that OpenCode keeps show in the conversation.
export function describeSessionMessages(
  messages: readonly SessionMessageInfo[],
  { sessionID, directory }: SessionPlace,
): ConversationEntry[] {
  let current = messages.find((message) => message.type === 'location-switched')?.previous?.location.directory ?? directory;
  return messages.flatMap((message) => {
    if (message.type === 'location-switched') current = message.location.directory;
    return describeSessionMessage(message, { sessionID, directory: current }) ?? [];
  });
}

// Null for what the user need not see, such as a switch of model, which the next step names.
function describeSessionMessage(message: SessionMessageInfo, place: SessionPlace): ConversationEntry | null {
  const { type } = message;
  switch (type) {
    case 'user':
      return buildUserMessage({ sessionID: place.sessionID, messageID: message.id }, message);
    case 'assistant':
      return { ...buildStep(message.id, message), parts: describeContent(message, place), failure: describeFailure(message.error) };
    case 'idle':
      return describeRunEnd(message);
    case 'compaction':
      return message.status === 'completed' ? { kind: 'summary', id: message.id } : null;
    case 'agent-switched':
    case 'model-switched':
    case 'location-switched':
    case 'synthetic':
    case 'system':
    case 'skill':
    case 'shell':
      return null;
    default:
      throw new UnreachableCaseError(type);
  }
}

export function listWaitingMessages(inbox: readonly SessionInboxInfo[]): UserMessage[] {
  return inbox.flatMap((item) =>
    item.type === 'user' ? [buildUserMessage({ sessionID: item.sessionID, messageID: item.id }, item.payload)] : [],
  );
}

// What OpenCode keeps with a message that says more than what the user wrote, such as where the brief is, or that devaim wrote for them.
export function buildMessageMetadata({ writtenText, request }: Pick<AgentMessage, 'writtenText' | 'request'>) {
  return { devaim: { ...(writtenText !== undefined && { writtenText }), ...(request && { request: { ...request } }) } };
}

function buildUserMessage(place: { sessionID: string; messageID: string }, { text, files = [], metadata }: UserPayload): UserMessage {
  const attachments = files.flatMap((file, rank): MessageAttachment[] => {
    const media = describeSentMedia(place, file, rank);
    if (media) return [media];
    // The text already says the name of a file that it mentions.
    return file.mention === undefined ? [{ kind: 'file', name: file.name ?? file.mime }] : [];
  });
  return {
    kind: 'user-message',
    id: place.messageID,
    text: readWrittenText(metadata) ?? text.replace(SUB_AGENT_GREETING, ''),
    attachments,
    request: readRequest(metadata),
  };
}

function readWrittenText(metadata: UserPayload['metadata']): string | null {
  const { writtenText } = readDevaimMetadata(metadata);
  return typeof writtenText === 'string' ? writtenText : null;
}

// Another version of devaim can write other kinds: the message then shows whole, as the user's own.
export function readRequest(metadata: UserPayload['metadata']): DevaimRequest | null {
  const { kind, subject, implementationId } = (readDevaimMetadata(metadata).request ?? {}) as Record<string, unknown>;
  if (kind === 'implement-plan') {
    return typeof implementationId === 'string' ? { kind, subject: null, implementationId } : null;
  }
  return isRequestKind(kind) ? { kind, subject: typeof subject === 'string' ? subject : null } : null;
}

function isRequestKind(kind: unknown): kind is SimpleRequestKind {
  return typeof kind === 'string' && Object.hasOwn(REQUEST_KINDS, kind);
}

function readDevaimMetadata(metadata: UserPayload['metadata']): Record<string, unknown> {
  return (metadata?.devaim ?? {}) as Record<string, unknown>;
}

function buildStep(id: string, { agent, model }: Pick<AssistantMessage, 'agent' | 'model'>): AgentStep {
  return {
    kind: 'agent-step',
    id,
    agentName: agent,
    model: `${model.providerID}/${model.id}`,
    variant: model.variant === undefined || model.variant === 'default' ? null : model.variant,
    parts: [],
    failure: null,
  };
}

function describeRunEnd({ id, outcome, error }: Extract<SessionMessageInfo, { type: 'idle' }>): ConversationEntry | null {
  switch (outcome) {
    case 'succeeded':
      return null;
    case 'interrupted':
      return { kind: 'stopped-run', id };
    case 'failed':
      return { kind: 'failed-run', id, reason: error === undefined ? '' : explainError(error) };
    default:
      throw new UnreachableCaseError(outcome);
  }
}

// OpenCode numbers the texts of a step in its events, and its thoughts apart. The message that it keeps has them in the
// same order, without their numbers.
function describeContent({ id: assistantMessageID, content, time }: AssistantMessage, place: SessionPlace): AgentStepPart[] {
  let textCount = 0;
  let thoughtCount = 0;
  const shown = content.filter((part) => part.type !== 'tool' || part.name !== TODO_TOOL);
  return shown.map((part) => {
    switch (part.type) {
      case 'text':
        return { kind: 'text', id: buildTextId(textCount++), text: part.text };
      case 'reasoning':
        return {
          kind: 'thought',
          id: buildThoughtId(thoughtCount++),
          text: part.text,
          startedAt: formatTime(part.time?.created ?? time.created),
          endedAt: part.time?.completed === undefined ? null : formatTime(part.time.completed),
        };
      case 'tool':
        return {
          kind: 'tool-call',
          id: part.id,
          toolName: part.name,
          media: [],
          edits: [],
          subAgentId: null,
          ...describeToolState({ sessionID: place.sessionID, assistantMessageID, id: part.id }, part, place.directory),
        };
      default:
        throw new UnreachableCaseError(part);
    }
  });
}

function describeToolState(
  place: CallPlace,
  { name: toolName, state }: { name: string; state: ToolState },
  directory: string,
): Pick<ToolCall, 'status' | 'input' | 'output'> & Partial<Pick<ToolCall, 'media' | 'edits' | 'subAgentId'>> {
  switch (state.status) {
    case 'streaming':
      return { status: 'being-written', input: {}, output: '' };
    case 'running':
      return { status: 'running', input: state.input, output: '' };
    case 'completed':
      return { input: state.input, ...describeDoneCall(place, { toolName, ...state }, directory) };
    case 'error':
      return { status: 'failed', input: state.input, output: state.error.message, media: listToolMedia(place, state.content) };
    default:
      throw new UnreachableCaseError(state);
  }
}

function describeDoneCall(
  place: CallPlace,
  { toolName, input, content, metadata }: AskedCall & { content: ToolOutput; metadata?: Record<string, unknown> },
  directory: string,
): Pick<ToolCall, 'status' | 'output' | 'media' | 'edits' | 'subAgentId'> {
  const output = joinTexts(content);
  const edits = listFileEdits({ toolName, input, metadata, output }, directory);
  return { status: 'done', output, media: listToolMedia(place, content), edits, subAgentId: findSubAgent(toolName, metadata) };
}

// The tool is done as soon as the sub-agent has started: OpenCode has each one work in the background.
function findSubAgent(toolName: string, metadata: Record<string, unknown> | undefined): string | null {
  const sessionID = toolName === SUB_AGENT_TOOL ? metadata?.sessionID : null;
  return typeof sessionID === 'string' ? sessionID : null;
}

function describeFailure(error: AssistantMessage['error']): string | null {
  return error === undefined || error.type === STOPPED_ERROR ? null : explainError(error);
}

// A provider can fail with no message. The type then says at least what kind of failure it is.
function explainError({ type, message }: { type: string; message: string }): string {
  return message.trim() === '' ? type : message;
}

function addPart({ assistantMessageID }: { assistantMessageID: string }, part: AgentStepPart): ConversationChange {
  return { kind: 'part-added', stepId: assistantMessageID, part };
}

function endText(
  { created }: ConversationEvent,
  partId: string,
  { assistantMessageID, text }: { assistantMessageID: string; text: string },
): ConversationChange {
  return { kind: 'text-ended', stepId: assistantMessageID, partId, text, endedAt: formatTime(created) };
}

function changeToolCall(
  { assistantMessageID, id }: Pick<CallPlace, 'assistantMessageID' | 'id'>,
  changes: Extract<ConversationChange, { kind: 'tool-call-changed' }>['changes'],
): ConversationChange {
  return { kind: 'tool-call-changed', stepId: assistantMessageID, toolCallId: id, changes };
}

function joinTexts(output: ToolOutput): string {
  return output.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
}

const buildTextId = (ordinal: number) => `text-${ordinal}`;
const buildThoughtId = (ordinal: number) => `thought-${ordinal}`;
const formatTime = (time: number) => new Date(time).toISOString();
