import type { ModelInfo, SessionInfo } from '@opencode/client';
import type { ConversationEvent } from '#main/integrations/opencode-conversation.ts';
import type { OpencodeExchange } from '../opencode-api-spec.ts';

export const OPENCODE_EVENT_TIME = Date.parse('2026-12-27T10:00:00.000Z');

// OpenCode's plugin list, asked and answered as the API spec of OpenCode 2.5.1 says.
export function generateOpencodeExchange(overrides: Partial<OpencodeExchange> = {}): OpencodeExchange {
  return {
    method: 'GET',
    url: 'http://127.0.0.1:4096/api/plugin',
    requestBody: '',
    status: 200,
    contentType: 'application/json',
    responseBody: JSON.stringify({ location: { directory: '/home/demo/acme' }, data: [] }),
    ...overrides,
  };
}

// A new session of OpenCode 2.5.1, in its project's folder, without a model.
export function generateOpencodeSession(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: 'ses_1',
    projectID: 'project-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1797849676663, updated: 1797849676663 },
    location: { directory: '/home/demo/acme' },
    ...overrides,
  };
}

// A free model of OpenCode 2.5.1, without variants.
export function generateOpencodeModel(overrides: Partial<ModelInfo> = {}): ModelInfo {
  return {
    id: 'big-pickle',
    modelID: 'big-pickle',
    providerID: 'opencode',
    name: 'Big Pickle',
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 1760659200000 },
    cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
    status: 'active',
    enabled: true,
    limit: { context: 200_000, output: 32_000 },
    ...overrides,
  };
}

// An event of a session of OpenCode 2.5.1, sent at the time of OPENCODE_EVENT_TIME.
export function generateConversationEvent<Type extends ConversationEvent['type']>(
  type: Type,
  data: Omit<Extract<ConversationEvent, { type: Type }>['data'], 'sessionID'>,
): ConversationEvent {
  return { id: 'evt_1', created: OPENCODE_EVENT_TIME, type, data: { sessionID: 'ses_1', ...data } } as unknown as ConversationEvent;
}
