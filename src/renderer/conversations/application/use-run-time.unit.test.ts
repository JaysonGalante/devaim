import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import type { AgentRun } from '#shared/contract';
import { generateAgentRun } from '#test-support/generators/conversation.ts';
import { useRunTime } from './use-run-time.ts';

const STARTED_AT = '2026-12-27T10:00:00.000Z';

afterEach(() => {
  vi.useRealTimers();
});

describe('useRunTime', () => {
  it('goes up only while the agent works and the user sees it, and is right at once when they come back', async () => {
    vi.useFakeTimers({ now: Date.parse(STARTED_AT) });
    const run = shallowRef<AgentRun | null>(null);
    const isShown = shallowRef(true);
    const scope = effectScope();
    const time = scope.run(() =>
      useRunTime(
        () => run.value,
        () => isShown.value,
      ),
    );
    const seen: Array<[number | null | undefined, number]> = [];
    const look = async () => {
      await nextTick();
      vi.advanceTimersByTime(2000);
      seen.push([time?.value, vi.getTimerCount()]);
    };

    await look();
    run.value = generateAgentRun({ startedAt: '2026-12-27T10:00:02.000Z' });
    await look();
    isShown.value = false;
    await look();
    isShown.value = true;
    await look();
    run.value = generateAgentRun({ startedAt: '2026-12-27T10:00:02.000Z', endedAt: '2026-12-27T10:00:09.000Z' });
    await look();
    run.value = generateAgentRun({ startedAt: '2026-12-27T10:00:10.000Z' });
    await look();
    scope.stop();

    expect({ seen, left: vi.getTimerCount() }).toEqual({
      seen: [
        [null, 0],
        [2000, 1],
        [2000, 0],
        [6000, 1],
        [7000, 0],
        [2000, 1],
      ],
      left: 0,
    });
  });
});
