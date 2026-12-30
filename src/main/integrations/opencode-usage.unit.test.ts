import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SessionMessageInfo } from '@opencode/client';
import type { ConversationUsage } from '#shared/contract';
import { itParam } from '#test-support/it-param.ts';
import { type ModelIdentity, type UsageEvent, createUsageFollower, describeUsage, findLastModel } from './opencode-usage.ts';

const OPUS = { providerID: 'anthropic', id: 'claude-opus-5-5' };
const HAIKU = { providerID: 'anthropic', id: 'claude-haiku-5-5' };
const LIMITS = new Map([
  ['anthropic/claude-opus-5-5', 1000],
  ['anthropic/claude-haiku-5-5', 200],
]);
// 100 tokens in all, but for those of the thoughts, which the model does not read again.
const TOKENS = { input: 10, output: 20, reasoning: 5, cache: { read: 30, write: 40 } };
const NO_TOKENS = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
const UNUSED: ConversationUsage = { contextTokens: null, contextLimit: null, cost: 0 };

describe('describeUsage', () => {
  itParam(
    'counts ${value.expected} tokens in the context after ${value.title}',
    [
      { title: 'no answer', messages: [], expected: null },
      { title: 'an answer', messages: [answer({ tokens: TOKENS })], expected: 100 },
      { title: 'an answer whose provider does not count', messages: [answer({ tokens: NO_TOKENS })], expected: null },
      {
        title: 'an answer that broke off',
        messages: [answer({ tokens: TOKENS }), answer({ tokens: NO_TOKENS, error: { type: 'aborted', message: '' } })],
        expected: 100,
      },
      { title: 'a summary', messages: [answer({ tokens: TOKENS }), summary('completed')], expected: null },
      { title: 'a summary that failed', messages: [answer({ tokens: TOKENS }), summary('failed')], expected: 100 },
    ],
    ({ messages, expected }) => {
      const usage = describeUsage(messages, 0.42);

      assert.deepEqual(usage, { contextTokens: expected, contextLimit: null, cost: 0.42 });
    },
  );
});

describe('findLastModel', () => {
  it('gives the model of the last answer', () => {
    const model = findLastModel([answer({ model: OPUS }), answer({ model: HAIKU }), summary('completed')]);

    assert.deepEqual(model, HAIKU);
  });
});

describe('createUsageFollower', () => {
  it('tells what each answer leaves in the context, against what its model holds', async () => {
    const { follow, told } = setUp();

    await follow(startStep(OPUS), endStep('agent'), startStep(HAIKU), summarize('agent'));

    assert.deepEqual(told, [
      { ...UNUSED, contextLimit: 1000 },
      { contextTokens: 100, contextLimit: 1000, cost: 0 },
      { contextTokens: 100, contextLimit: 200, cost: 0 },
      { contextTokens: null, contextLimit: 200, cost: 0 },
    ]);
  });

  it('adds what the sub-agents cost, and leaves their context out', async () => {
    const { follow, told } = setUp({ usage: { ...UNUSED, cost: 1 } });

    await follow(spend('agent', 1.5), endStep('helper'), spend('helper', 0.25), spend('helper', 0.5));

    assert.deepEqual(
      told,
      [1.5, 1.75, 2].map((cost) => ({ ...UNUSED, cost })),
    );
  });

  it('completes what the messages say, with what is newer in the events', async () => {
    const costs = Promise.withResolvers<Map<string, number>>();
    const { follower, follow, told } = setUp({
      usage: { contextTokens: 100, contextLimit: null, cost: 1 },
      model: OPUS,
      readSubAgentCosts: () => costs.promise,
    });

    const completing = follower.complete();
    await follow(spend('helper', 3));
    costs.resolve(new Map(Object.entries({ helper: 2, other: 0.5 })));
    await completing;

    assert.deepEqual(told.at(-1), { contextTokens: 100, contextLimit: 1000, cost: 4.5 });
  });

  it('reads the limits again once OpenCode has listed its models, and no more once it has the one of the model', async () => {
    const answers = [new Map<string, number>(), LIMITS];
    let readCount = 0;
    const { follow, told } = setUp({ readContextLimits: async () => answers[readCount++] ?? LIMITS });

    await follow(startStep(OPUS), listModels(), listModels(), startStep(OPUS));

    assert.deepEqual({ told, readCount }, { told: [{ ...UNUSED, contextLimit: 1000 }], readCount: 2 });
  });

  it('keeps the limit when an older read, from before OpenCode listed its models, ends last', async () => {
    const early = Promise.withResolvers<Map<string, number>>();
    const answers = [early.promise, Promise.resolve(LIMITS)];
    let readCount = 0;
    const { follow, told } = setUp({ readContextLimits: () => answers[readCount++] ?? Promise.resolve(LIMITS) });

    await follow(startStep(OPUS), listModels());
    early.resolve(new Map());
    await follow(spend('agent', 1));

    assert.deepEqual(told.at(-1), { contextTokens: null, contextLimit: 1000, cost: 1 });
  });

  it('gives no limit for a model that says none', async () => {
    const { follow, told } = setUp({ readContextLimits: async () => new Map([['anthropic/claude-opus-5-5', 0]]) });

    await follow(startStep(OPUS), endStep('agent'));

    assert.deepEqual(told, [{ ...UNUSED, contextTokens: 100 }]);
  });

  it('goes on when OpenCode does not answer', async () => {
    const failure = new Error('No answer.');
    const { follow, told, failures } = setUp({ readContextLimits: () => Promise.reject(failure) });

    await follow(startStep(OPUS), endStep('agent'));

    assert.deepEqual({ told, failures }, { told: [{ ...UNUSED, contextTokens: 100 }], failures: [failure] });
  });
});

function setUp({
  usage = UNUSED,
  model,
  readContextLimits = async () => LIMITS,
  readSubAgentCosts = async () => new Map<string, number>(),
}: {
  usage?: ConversationUsage;
  model?: ModelIdentity;
  readContextLimits?: () => Promise<Map<string, number>>;
  readSubAgentCosts?: () => Promise<Map<string, number>>;
} = {}) {
  const told: ConversationUsage[] = [];
  const failures: unknown[] = [];
  const follower = createUsageFollower(
    'agent',
    { usage, model },
    {
      readContextLimits,
      readSubAgentCosts,
      onChange: (next) => void told.push(next),
      onFailure: (error) => void failures.push(error),
    },
  );
  // The reads of one event end before the next one comes.
  const follow = async (...events: UsageEvent[]) => {
    for (const event of events) {
      follower.follow(event);
      await new Promise(setImmediate);
    }
  };
  return { follower, follow, told, failures };
}

function answer(message: object): SessionMessageInfo {
  return { type: 'assistant', id: 'msg_1', model: OPUS, content: [], ...message } as unknown as SessionMessageInfo;
}

function summary(status: string): SessionMessageInfo {
  return { type: 'compaction', id: 'msg_2', status } as unknown as SessionMessageInfo;
}

function startStep(model: ModelIdentity): UsageEvent {
  return { type: 'session.step.started', data: { sessionID: 'agent', model } } as UsageEvent;
}

function endStep(sessionID: string): UsageEvent {
  return { type: 'session.step.ended', data: { sessionID, tokens: TOKENS } } as UsageEvent;
}

function summarize(sessionID: string): UsageEvent {
  return { type: 'session.compaction.ended', data: { sessionID } } as UsageEvent;
}

function spend(sessionID: string, cost: number): UsageEvent {
  return { type: 'session.usage.updated', data: { sessionID, cost, tokens: TOKENS } } as UsageEvent;
}

function listModels(): UsageEvent {
  return { type: 'model.updated', data: {} } as UsageEvent;
}
