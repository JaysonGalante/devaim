import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import { TURN_MS, useWholeTurn } from './use-whole-turn.ts';

function followReads({ isReading: isReadingFirst }: { isReading: boolean }) {
  const isReading = shallowRef(isReadingFirst);
  const scope = effectScope();
  const isTurning = scope.run(() => useWholeTurn(() => isReading.value));
  const readFor = async (ms: number) => {
    isReading.value = true;
    await nextTick();
    await vi.advanceTimersByTimeAsync(ms);
    isReading.value = false;
    await nextTick();
  };
  return { isReading, isTurning, readFor, scope };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useWholeTurn', () => {
  it('does not turn before a read', async () => {
    const { isTurning } = followReads({ isReading: false });

    await vi.advanceTimersByTimeAsync(TURN_MS);

    expect(isTurning?.value).toBe(false);
  });

  it('makes a whole turn for a read that ends before', async () => {
    const { isTurning, readFor } = followReads({ isReading: false });

    await readFor(10);
    await vi.advanceTimersByTimeAsync(TURN_MS - 11);
    const beforeTheEnd = isTurning?.value;
    await vi.advanceTimersByTimeAsync(1);

    expect({ beforeTheEnd, after: isTurning?.value }).toEqual({ beforeTheEnd: true, after: false });
  });

  it('stops with a read that takes longer than a turn', async () => {
    const { isReading, isTurning } = followReads({ isReading: true });
    await vi.advanceTimersByTimeAsync(3 * TURN_MS);
    const whileItReads = isTurning?.value;

    isReading.value = false;
    await nextTick();

    expect({ whileItReads, after: isTurning?.value }).toEqual({ whileItReads: true, after: false });
  });

  it('makes a whole turn for each short read, not for the first one only', async () => {
    const { isTurning, readFor } = followReads({ isReading: false });
    await readFor(10);
    await vi.advanceTimersByTimeAsync(5 * TURN_MS);

    await readFor(10);
    await vi.advanceTimersByTimeAsync(TURN_MS - 11);

    expect(isTurning?.value).toBe(true);
  });

  it('stops after one turn when the clock of the computer goes back during the read', async () => {
    const { isReading, isTurning } = followReads({ isReading: true });
    vi.setSystemTime(Date.now() - 60 * 60 * 1000);

    isReading.value = false;
    await nextTick();
    await vi.advanceTimersByTimeAsync(TURN_MS);

    expect(isTurning?.value).toBe(false);
  });

  it('turns from the start for a read that runs as the screen opens', () => {
    const { isTurning } = followReads({ isReading: true });

    expect(isTurning?.value).toBe(true);
  });

  it('goes on for a read that starts before the end of the turn', async () => {
    const { isReading, isTurning, readFor } = followReads({ isReading: false });
    await readFor(10);

    isReading.value = true;
    await nextTick();
    await vi.advanceTimersByTimeAsync(2 * TURN_MS);

    expect(isTurning?.value).toBe(true);
  });

  it('leaves no timer once its screen closes', async () => {
    const { readFor, scope } = followReads({ isReading: false });
    await readFor(10);
    const timers = vi.getTimerCount();

    scope.stop();

    expect([timers, vi.getTimerCount()]).toEqual([1, 0]);
  });
});
