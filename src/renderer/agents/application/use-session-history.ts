import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, onScopeDispose, ref } from 'vue';
import type { SessionSummary } from '#shared/contract';
import { describeSessionTitle } from '../domain/session-history.ts';
import { AGENT_GATEWAY } from './ports.ts';
import { deleteSession, sessionHistoryQuery } from './queries.ts';

export interface SessionHistory {
  // The sessions OpenCode kept for the repository, newest first, as last read. Undefined until the first read answers.
  readonly sessions: Readonly<Ref<readonly SessionSummary[] | undefined>>;
  readonly isReading: Readonly<Ref<boolean>>;
  // Why the last read failed, until a read succeeds.
  readonly readError: Readonly<Ref<Error | null>>;
  // When the sessions were last read, in milliseconds, and 0 until then. A screen draws "2 hours ago" again after each
  // read, even when the sessions did not change.
  readonly readAt: Readonly<Ref<number>>;
  // Why the last deletion failed, until the sessions are read again after it, or the user deletes another session.
  readonly deleteError: Readonly<Ref<Error | null>>;
  readonly refresh: () => void;
  // Deletes a session once the user confirms it, in a dialog of the main process.
  readonly deleteSession: (session: SessionSummary) => void;
}

// The history of the OpenCode sessions, read again when it is marked stale, and the deletion of a session.
export function useSessionHistory(): SessionHistory {
  const agents = inject(AGENT_GATEWAY);
  if (!agents) throw new Error('The agents gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const historyQuery = sessionHistoryQuery(agents);
  const { data, isFetching, error: readError, dataUpdatedAt, refetch } = useQuery(historyQuery);
  // The reads of the sessions that ended since the last deletion failed. A deletion that fails reads the sessions
  // again before it fails (runChange), so its error shows until the next read. The cache tells each read as it ends:
  // what useQuery gives arrives later, and two reads can end in the same millisecond.
  const readsSinceFailure = ref(0);
  const queryHash = hashKey(historyQuery.queryKey);
  onScopeDispose(
    queryClient.getQueryCache().subscribe((event) => {
      const isReadEnd = event.type === 'updated' && (event.action.type === 'success' || event.action.type === 'error');
      if (isReadEnd && event.query.queryHash === queryHash) readsSinceFailure.value += 1;
    }),
  );
  const { mutate, error: deletionError } = useMutation<boolean, Error, SessionSummary>({
    mutationFn: (session) => deleteSession({ queryClient, agents }, session.id, describeSessionTitle(session)),
    onError: () => {
      readsSinceFailure.value = 0;
    },
  });

  return {
    sessions: data,
    isReading: isFetching,
    readError,
    readAt: dataUpdatedAt,
    deleteError: computed(() => (readsSinceFailure.value === 0 ? deletionError.value : null)),
    refresh: () => {
      void refetch();
    },
    deleteSession: (session) => {
      mutate(session);
    },
  };
}
