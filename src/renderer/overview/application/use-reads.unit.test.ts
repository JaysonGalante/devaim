import { describe, expect, it } from 'vitest';
import { computed, nextTick, shallowRef, watch } from 'vue';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useReads } from './use-reads.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('useReads', () => {
  it('never gives the read of a key to another one, even to who looks at each change', async () => {
    const keys = shallowRef(['two']);
    const app = createScreenApp();
    const reads = await app.mountComposable(() =>
      useReads(
        () => keys.value,
        (key) => ({ queryKey: ['test', key], queryFn: () => Promise.resolve(`read of ${key}`) }),
      ),
    );
    await settle();
    const seen: Array<[string, string | undefined]> = [];
    const pairs = computed(() => keys.value.map((key): [string, string | undefined] => [key, reads.byKey().get(key)?.data]));
    const stop = watch(pairs, (listed) => seen.push(...listed), { flush: 'sync', immediate: true });

    for (const listed of [['one', 'two'], ['three', 'one', 'two'], ['one'], []]) {
      keys.value = listed;
      await nextTick();
      await settle();
    }
    stop();

    expect(seen.filter(([key, data]) => data !== undefined && data !== `read of ${key}`)).toEqual([]);
    expect(seen).toContainEqual(['three', 'read of three']);
    expect([...reads.byKey().keys()]).toEqual([]);
  });
});
