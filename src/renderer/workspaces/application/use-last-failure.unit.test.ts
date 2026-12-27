import { describe, expect, it } from 'vitest';
import { useLastFailure } from './use-last-failure.ts';

const fail = (message: string) => () => Promise.reject(new Error(message));
const work = () => Promise.resolve();

describe('useLastFailure', () => {
  it('keeps why the last action failed until an action works, and counts the failures', async () => {
    const { error, failures, attempt } = useLastFailure();
    const seen: unknown[] = [];

    for (const action of [fail('No space left'), fail('No space left'), fail('EACCES'), work]) {
      seen.push([await attempt(action), error.value instanceof Error ? error.value.message : error.value, failures.value]);
    }

    expect(seen).toEqual([
      [false, 'No space left', 1],
      [false, 'No space left', 2],
      [false, 'EACCES', 3],
      [true, null, 3],
    ]);
  });

  it('keeps the reason while the next action runs', async () => {
    const { error, attempt } = useLastFailure();
    await attempt(fail('EACCES'));
    const { promise, resolve } = Promise.withResolvers<undefined>();

    const next = attempt(() => promise);
    const whileRunning = error.value;
    resolve(undefined);
    await next;

    expect({ whileRunning, after: error.value }).toEqual({ whileRunning: new Error('EACCES'), after: null });
  });

  it('forgets the failure that the user dismisses', async () => {
    const { error, dismiss, attempt } = useLastFailure();
    await attempt(fail('EACCES'));

    dismiss();

    expect(error.value).toBeNull();
  });
});
