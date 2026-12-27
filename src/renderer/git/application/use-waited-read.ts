import { type Ref, computed, shallowRef } from 'vue';
import type { ReadFailure } from '../domain/changes.ts';
import { useReadFailure } from './use-read-failure.ts';

export interface WaitedRead {
  readonly failure: Readonly<Ref<ReadFailure>>;
  // Whether the user waits for the read: the first one of what readKey tells, or Refresh. Not the reads between, nor those
  // that try a first read again.
  readonly isWaiting: Readonly<Ref<boolean>>;
  // Reads again now, even while an older read runs. Resolves once it is read, or once that failed.
  readonly refresh: () => Promise<void>;
}

// Follows a query that reads again and again by itself. readKey tells what it reads, such as a worktree.
export function useWaitedRead(
  {
    data,
    error,
    isFetching,
    refetch,
  }: {
    data: Readonly<Ref<unknown>>;
    error: Readonly<Ref<unknown>>;
    isFetching: Readonly<Ref<boolean>>;
    refetch: () => Promise<unknown>;
  },
  readKey: Readonly<Ref<string>>,
): WaitedRead {
  const { failure, sayAgain } = useReadFailure({ error, isFetching }, readKey);
  // What Refresh reads: the user can go elsewhere before that read ends.
  const refreshedKey = shallowRef<string | null>(null);
  const isFirstRead = computed(() => isFetching.value && data.value === undefined && failure.value.error === null);
  return {
    failure,
    isWaiting: computed(() => refreshedKey.value === readKey.value || isFirstRead.value),
    refresh: async () => {
      const refreshed = readKey.value;
      refreshedKey.value = refreshed;
      sayAgain();
      await refetch();
      if (refreshedKey.value === refreshed) refreshedKey.value = null;
    },
  };
}
