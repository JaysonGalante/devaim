import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSharedReads } from './shared-reads.ts';

// Reads that the test sends and answers itself, counted from 1. Each answers its number.
function setUpReads() {
  const share = createSharedReads();
  const reads = new Map<number, { send(): void; answer(): void; fail(error: Error): void }>();
  return {
    read: (key = 'config') =>
      share(key, (markSent) => {
        const { promise, resolve, reject } = Promise.withResolvers<number>();
        const readNumber = reads.size + 1;
        reads.set(readNumber, { send: markSent, answer: () => resolve(readNumber), fail: reject });
        return promise;
      }),
    send: (readNumber: number) => reads.get(readNumber)?.send(),
    answer: (readNumber: number) => reads.get(readNumber)?.answer(),
    fail: (readNumber: number, error: Error) => reads.get(readNumber)?.fail(error),
    countReads: () => reads.size,
  };
}

describe('createSharedReads', () => {
  it('gives one read to the calls made before it is sent', async () => {
    const { read, send, answer, countReads } = setUpReads();
    const calls = [read(), read(), read()];
    send(1);
    answer(1);

    const answers = await Promise.all(calls);

    assert.deepEqual({ answers, readCount: countReads() }, { answers: [1, 1, 1], readCount: 1 });
  });

  it('starts another read for the calls made once the first one is sent, which share it', async () => {
    const { read, send, answer, countReads } = setUpReads();
    const first = read();
    send(1);
    const later = [read()];
    answer(1);
    await first;
    later.push(read());
    answer(2);

    const answers = await Promise.all([first, ...later]);

    assert.deepEqual({ answers, readCount: countReads() }, { answers: [1, 2, 2], readCount: 2 });
  });

  it('never shares the read of another key', async () => {
    const { read, answer } = setUpReads();
    const calls = [read('acme'), read('beta')];
    answer(1);
    answer(2);

    const answers = await Promise.all(calls);

    assert.deepEqual(answers, [1, 2]);
  });

  it('fails every call of a read that fails before it is sent, and starts another one for the next call', async () => {
    const { read, answer, fail } = setUpReads();
    const calls = [read(), read()];
    fail(1, new Error('OpenCode did not start.'));
    const outcomes = await Promise.allSettled(calls);

    const next = read();

    answer(2);
    assert.deepEqual(
      { reasons: outcomes.map((outcome) => outcome.status === 'rejected' && (outcome.reason as Error).message), next: await next },
      { reasons: ['OpenCode did not start.', 'OpenCode did not start.'], next: 2 },
    );
  });

  it('starts a read for each call when the read is sent at once', async () => {
    const share = createSharedReads();
    let readCount = 0;
    const read = () =>
      share('config', async (markSent) => {
        markSent();
        readCount += 1;
        return readCount;
      });

    const answers = await Promise.all([read(), read()]);

    assert.deepEqual(answers, [1, 2]);
  });
});
