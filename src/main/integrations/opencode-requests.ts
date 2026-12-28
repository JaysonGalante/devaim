import type { FormInfo, OpenCodeEvent, PermissionReplyInput } from '@opencode/client';
import type { AgentQuestion, AgentRequest, ConversationChange, PermissionAnswer, QuestionAnswers } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import type { WorkEvent } from './opencode-work.ts';

// The events of OpenCode that tell what an agent asks the user.
export const REQUEST_EVENT_TYPES = [
  'permission.asked',
  'permission.replied',
  'form.created',
  'form.replied',
  'form.cancelled',
  // It comes before what the tool asks.
  'session.tool.called',
] as const satisfies ReadonlyArray<OpenCodeEvent['type']>;

type RequestEventType = (typeof REQUEST_EVENT_TYPES)[number];
export type RequestEvent = { [Type in RequestEventType]: Pick<Extract<OpenCodeEvent, { type: Type }>, 'type' | 'data'> }[RequestEventType];

type FormField = FormInfo['fields'][number];
type FormAnswer = Record<string, string | number | boolean | string[]>;

// A request that waits, with what an answer to OpenCode needs.
export interface PendingRequest {
  // The session that asks: that of the agent, or that of one of its sub-agents.
  sessionId: string;
  fields: readonly FormField[];
}

export interface RequestFollower {
  follow(event: RequestEvent | WorkEvent): ConversationChange[];
  find(requestId: string): PendingRequest | undefined;
}

// OpenCode asks some questions for itself, such as those of a sign-in, in no session of an agent.
const OWN_SESSION = 'global';

// Follows what an agent and its sub-agents ask, until the user answers.
export function createRequestFollower(): RequestFollower {
  const pending = new Map<string, PendingRequest>();
  // What each session that works gave to its tools, by call.
  const inputs = new Map<string, Map<string, Record<string, unknown>>>();
  const open = (request: AgentRequest, details: PendingRequest): ConversationChange[] => {
    pending.set(request.id, details);
    return [{ kind: 'request-asked', request }];
  };
  const close = (requestIds: string[]): ConversationChange[] =>
    requestIds.filter((id) => pending.delete(id)).map((requestId) => ({ kind: 'request-closed', requestId }));

  return {
    find: (requestId) => pending.get(requestId),

    follow({ type, data }) {
      switch (type) {
        case 'permission.asked': {
          const { id, sessionID, action, resources, save, source } = data;
          const input = (source && inputs.get(sessionID)?.get(buildCallKey(source.messageID, source.id))) ?? {};
          return open(
            { kind: 'permission', id, action, resources, input, allowedForAlways: save ?? [] },
            { sessionId: sessionID, fields: [] },
          );
        }
        case 'session.tool.called': {
          const { sessionID, assistantMessageID, id, input } = data;
          const ofSession = inputs.get(sessionID) ?? new Map<string, Record<string, unknown>>();
          inputs.set(sessionID, ofSession.set(buildCallKey(assistantMessageID, id), input));
          return [];
        }
        case 'form.created': {
          const { id, sessionID, fields } = data.form;
          if (sessionID === OWN_SESSION) return [];
          return open({ kind: 'question', id, questions: fields.map(describeQuestion) }, { sessionId: sessionID, fields });
        }
        case 'permission.replied':
          return close([data.requestID]);
        case 'form.replied':
        case 'form.cancelled':
          return close([data.id]);
        case 'session.execution.started':
          return [];
        // OpenCode drops the permission that a session waits for when the user stops it, and sends no event for it.
        case 'session.execution.succeeded':
        case 'session.execution.failed':
        case 'session.execution.interrupted':
        case 'session.deleted':
          inputs.delete(data.sessionID);
          return close([...pending].flatMap(([id, { sessionId }]) => (sessionId === data.sessionID ? [id] : [])));
        default:
          throw new UnreachableCaseError(type);
      }
    },
  };
}

// Two answers of a model can name their calls the same.
function buildCallKey(messageId: string, callId: string): string {
  return `${messageId} ${callId}`;
}

export function describePermissionAnswer(answer: PermissionAnswer): Pick<PermissionReplyInput, 'decision' | 'message'> {
  switch (answer.kind) {
    case 'once':
    case 'always':
      return { decision: answer.kind };
    case 'denied':
      return { decision: 'reject', ...(answer.reason !== null && { message: answer.reason }) };
    default:
      throw new UnreachableCaseError(answer);
  }
}

// The answer in the types that each field takes. A question left out has no answer.
export function buildFormAnswer(fields: readonly FormField[], answers: QuestionAnswers): FormAnswer {
  return Object.fromEntries(
    fields.flatMap((field) => {
      const values = answers[field.key] ?? [];
      const [value] = values;
      return value === undefined ? [] : [[field.key, convertAnswer(field, value, values)] as const];
    }),
  );
}

function convertAnswer(field: FormField, value: string, values: string[]): string | number | boolean | string[] {
  switch (field.type) {
    case 'string':
    case 'external':
      return value;
    case 'multiselect':
      return values;
    case 'number':
    case 'integer':
      return Number(value);
    case 'boolean':
      return value === String(true);
    default:
      throw new UnreachableCaseError(field);
  }
}

function describeQuestion(field: FormField): AgentQuestion {
  const { options, takesOwnWords } = describeChoice(field);
  return {
    id: field.key,
    title: field.title ?? '',
    text: field.type === 'external' ? [field.description, field.url].filter(Boolean).join(' ') : (field.description ?? ''),
    options,
    canChooseSeveral: field.type === 'multiselect',
    takesOwnWords,
  };
}

function describeChoice(field: FormField): Pick<AgentQuestion, 'options' | 'takesOwnWords'> {
  switch (field.type) {
    case 'string':
    case 'multiselect': {
      const options = (field.options ?? []).map(({ value, label, description = '' }) => ({ value, label, description }));
      return { options, takesOwnWords: field.custom === true || options.length === 0 };
    }
    case 'boolean':
      return {
        options: [true, false].map((value) => ({ value: String(value), label: String(value), description: '' })),
        takesOwnWords: false,
      };
    case 'number':
    case 'integer':
      return { options: [], takesOwnWords: true };
    case 'external':
      return { options: [], takesOwnWords: false };
    default:
      throw new UnreachableCaseError(field);
  }
}
