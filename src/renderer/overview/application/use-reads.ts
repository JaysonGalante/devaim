import { type QueryKey, type UseQueryOptions, useQueries } from '@tanstack/vue-query';
import { computed, shallowRef, watch } from 'vue';

export interface Read<Data> {
  readonly data: Data | undefined;
  readonly error: Error | null;
  // Whether it was never read yet, nor failed to be.
  readonly isPending: boolean;
  readonly isFetching: boolean;
  readonly dataUpdatedAt: number;
  readonly refetch: () => Promise<unknown>;
}

export interface Reads<Data> {
  readonly byKey: () => ReadonlyMap<string, Read<Data>>;
  readonly list: () => ReadonlyArray<Read<Data>>;
}

// One read for each key, such as a file for each project. It follows the keys as they come and go.
export function useReads<Data, Key extends QueryKey>(
  listKeys: () => readonly string[],
  buildQuery: (key: string) => UseQueryOptions<Data, Error, Data, Data, Key>,
): Reads<Data> {
  const keys = computed(listKeys);
  const results = useQueries({ queries: computed(() => keys.value.map(buildQuery)) as never, shallow: true });
  const reads = shallowRef<ReadonlyMap<string, Read<Data>>>(new Map());
  // The results come in the order of the keys, a moment after these change. Paired at once, no key ever has the read of another.
  watch(
    results,
    (listed) => {
      reads.value = new Map((listed as unknown as ReadonlyArray<Read<Data>>).map((read, index) => [keys.value[index] ?? '', read]));
    },
    { immediate: true, flush: 'sync' },
  );
  return { byKey: () => reads.value, list: () => [...reads.value.values()] };
}
