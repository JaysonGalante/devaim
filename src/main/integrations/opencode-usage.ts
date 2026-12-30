import { isDeepStrictEqual } from 'node:util';
import type { OpenCodeEvent, SessionMessageInfo, TokenUsageInfo } from '@opencode/client';
import type { ConversationUsage } from '#shared/contract';

// The events of OpenCode that tell what a session uses of its model, and what it costs.
export const USAGE_EVENT_TYPES = [
  'session.step.started',
  'session.step.ended',
  'session.compaction.ended',
  'session.usage.updated',
  // OpenCode lists its models a little after its start.
  'model.updated',
] as const satisfies ReadonlyArray<OpenCodeEvent['type']>;

type UsageEventType = (typeof USAGE_EVENT_TYPES)[number];
export type UsageEvent = { [Type in UsageEventType]: Pick<Extract<OpenCodeEvent, { type: Type }>, 'type' | 'data'> }[UsageEventType];

export interface ModelIdentity {
  providerID: string;
  id: string;
}

export interface UsageFollower {
  follow(event: UsageEvent): void;
  // Reads what the messages of the session do not say: how much its model can hold, and what its sub-agents cost.
  complete(): Promise<void>;
}

// What the last answer that the agent keeps in its context says of it.
export function describeUsage(messages: readonly SessionMessageInfo[], cost: number): ConversationUsage {
  const contextTokens = messages.reduce<number | null>((last, message) => {
    if (message.type === 'compaction') return message.status === 'completed' ? null : last;
    return message.type === 'assistant' && message.tokens && !message.error ? countContextTokens(message.tokens) : last;
  }, null);
  return { contextTokens, contextLimit: null, cost };
}

// The model of the last answer. Undefined before the first one.
export function findLastModel(messages: readonly SessionMessageInfo[]): ModelIdentity | undefined {
  return messages.findLast((message) => message.type === 'assistant')?.model;
}

// Follows what a session uses. The sessions of the sub-agents have a context and a cost of their own: only their cost counts here.
export function createUsageFollower(
  sessionId: string,
  { usage: first, model: firstModel }: { usage: ConversationUsage; model: ModelIdentity | undefined },
  {
    readContextLimits,
    readSubAgentCosts,
    onChange,
    onFailure,
  }: {
    // How many tokens each model holds, by its key.
    readContextLimits(): Promise<Map<string, number>>;
    readSubAgentCosts(): Promise<Map<string, number>>;
    onChange(usage: ConversationUsage): void;
    onFailure(error: unknown): void;
  },
): UsageFollower {
  let usage = first;
  let model = firstModel;
  let limits = new Map<string, number>();
  const costs = new Map([[sessionId, first.cost]]);

  const tell = (changes: Partial<ConversationUsage>) => {
    const next = { ...usage, ...changes };
    if (isDeepStrictEqual(next, usage)) return;
    usage = next;
    onChange(usage);
  };
  const tellLimit = () => tell({ contextLimit: (model && limits.get(buildModelKey(model))) || null });
  const tellCost = () => tell({ cost: [...costs.values()].reduce((total, cost) => total + cost, 0) });
  let readCount = 0;
  const refreshLimit = async () => {
    if (model && !limits.has(buildModelKey(model))) {
      const count = (readCount += 1);
      const known = await readContextLimits();
      // OpenCode may have listed no model yet for an older read, which can end last.
      if (count !== readCount) return;
      limits = known;
    }
    tellLimit();
  };

  const followOwn = (event: Exclude<UsageEvent, { type: 'model.updated' | 'session.usage.updated' }>) => {
    if (event.type === 'session.step.started') {
      model = event.data.model;
      refreshLimit().catch(onFailure);
    } else tell({ contextTokens: event.type === 'session.step.ended' ? countContextTokens(event.data.tokens) : null });
  };

  return {
    follow(event) {
      if (event.type === 'model.updated') refreshLimit().catch(onFailure);
      else if (event.type === 'session.usage.updated') {
        costs.set(event.data.sessionID, event.data.cost);
        tellCost();
      } else if (event.data.sessionID === sessionId) followOwn(event);
    },
    async complete() {
      const readCosts = async () => {
        const known = await readSubAgentCosts();
        // An event is newer than what was read meanwhile.
        for (const [id, cost] of known) if (!costs.has(id)) costs.set(id, cost);
        tellCost();
      };
      await Promise.all([refreshLimit(), readCosts()]);
    },
  };
}

export function buildModelKey({ providerID, id }: ModelIdentity): string {
  return `${providerID}/${id}`;
}

// What the model read, and what it answered, which it reads next time. Null when its provider does not count.
function countContextTokens({ input, output, cache }: TokenUsageInfo): number | null {
  return input + cache.read + cache.write + output || null;
}
