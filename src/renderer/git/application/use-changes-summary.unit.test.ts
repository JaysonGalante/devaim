import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useChangesSummary } from './use-changes-summary.ts';

const READ_INTERVAL_MS = 5000;

afterEach(() => {
  vi.useRealTimers();
});

describe('useChangesSummary', () => {
  it('reads the changes as the screen shows, then again and again while the agent works, and once it rests', async () => {
    vi.useFakeTimers();
    let fileCount = 0;
    const read = vi.fn(() => {
      fileCount += 1;
      return Promise.resolve(generateBranchChanges({ uncommitted: Array.from({ length: fileCount }, () => generateChangedFile()) }));
    });
    const [isShown, isWorking] = [shallowRef(false), shallowRef(false)];
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchChanges: read }) });
    const summary = await app.mountComposable(() =>
      useChangesSummary('project-1', { isShown: () => isShown.value, isWorking: () => isWorking.value }),
    );
    const told: Array<number | undefined> = [];
    const wait = async (delayMs: number) => {
      await nextTick();
      await vi.advanceTimersByTimeAsync(delayMs);
      told.push(summary.value?.fileCount);
    };

    await wait(READ_INTERVAL_MS);
    isShown.value = true;
    await wait(1);
    await wait(READ_INTERVAL_MS);
    isWorking.value = true;
    await wait(READ_INTERVAL_MS + 1);
    isWorking.value = false;
    await wait(1);
    await wait(READ_INTERVAL_MS);

    expect(told).toEqual([undefined, 1, 1, 2, 3, 3]);
  });
});
