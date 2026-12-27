import { describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useUncommittedCounts } from './use-uncommitted-counts.ts';

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

describe('useUncommittedCounts', () => {
  it('reads the counts each time they are wanted, and keeps the last ones', async () => {
    const read = vi.fn().mockResolvedValueOnce({ '/w/a': 1 }).mockResolvedValueOnce({ '/w/a': 2 });
    const isWanted = shallowRef(false);
    const app = createScreenApp({ devaim: createFakeDevaim({ countUncommittedFiles: read }) });
    const counts = await app.mountComposable(() => useUncommittedCounts('project-1', () => isWanted.value));
    await settle();
    const before = { counts: counts.value, reads: read.mock.calls.length };

    isWanted.value = true;
    await settle();
    isWanted.value = false;
    await settle();
    const first = { counts: counts.value, reads: read.mock.calls.length };
    isWanted.value = true;
    await settle();

    expect({ before, first, second: { counts: counts.value, reads: read.mock.calls } }).toEqual({
      before: { counts: {}, reads: 0 },
      first: { counts: { '/w/a': 1 }, reads: 1 },
      second: { counts: { '/w/a': 2 }, reads: [['project-1'], ['project-1']] },
    });
  });
});
