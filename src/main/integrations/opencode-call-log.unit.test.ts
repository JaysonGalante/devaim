import assert from 'node:assert/strict';
import { type TestContext, describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { logOpencodeCalls } from './opencode-call-log.ts';

function setUpLog(context: TestContext) {
  const debug = context.mock.method(console, 'debug', () => {});
  let now = 1_000;
  context.mock.method(performance, 'now', () => now);
  return {
    passTime: (durationMs: number) => (now += durationMs),
    readLines: () => debug.mock.calls.map(({ arguments: args }) => args.join(' ')),
  };
}

describe('logOpencodeCalls', () => {
  it('logs the name and the duration of a call once it ends, and gives its answer', async (context: TestContext) => {
    const { passTime, readLines } = setUpLog(context);
    const answer = Promise.withResolvers<string[]>();
    const opencode = logOpencodeCalls({ listModels: (_configContent: string) => answer.promise });
    const call = opencode.listModels('{"apiKey":"sk-secret"}');
    const linesBefore = readLines();
    passTime(1_352.4);

    answer.resolve(['openai/gpt-5']);

    assert.deepEqual(
      { models: await call, linesBefore, lines: readLines() },
      { models: ['openai/gpt-5'], linesBefore: [], lines: ['OpenCode listModels: done in 1352 ms'] },
    );
  });

  it('logs that a call failed without its error, which can hold a key, and fails with the same error', async (context: TestContext) => {
    const { passTime, readLines } = setUpLog(context);
    const error = new Error('OpenCode refused sk-secret');
    const opencode = logOpencodeCalls({
      async connectProviderWithKey(_providerId: string, _key: string) {
        passTime(20);
        throw error;
      },
    });

    await assert.rejects(() => opencode.connectProviderWithKey('openai', 'sk-secret'), error);
    await setImmediate();

    assert.deepEqual(readLines(), ['OpenCode connectProviderWithKey: failed after 20 ms']);
  });

  it('does not log what is not a call to OpenCode', (context: TestContext) => {
    const { readLines } = setUpLog(context);
    const opencode = logOpencodeCalls({ binaryPath: '/opt/opencode', environment: () => ({ OPENAI_API_KEY: 'sk-secret' }) });

    const read = { binaryPath: opencode.binaryPath, environment: opencode.environment() };

    assert.deepEqual(
      { read, lines: readLines() },
      { read: { binaryPath: '/opt/opencode', environment: { OPENAI_API_KEY: 'sk-secret' } }, lines: [] },
    );
  });
});
