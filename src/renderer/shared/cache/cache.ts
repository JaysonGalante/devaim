import { type DataTag, type Query, type QueryClient, type QueryKey, hashKey } from '@tanstack/vue-query';

// What the queries of each context share to keep the cache of the window: the rules are in
// docs/window/data-from-main-process.md.

export interface MarkFilters {
  readonly queryKey: QueryKey;
  readonly predicate?: (query: Query) => boolean;
}

export function write<Data>(queryClient: QueryClient, queryKey: DataTag<QueryKey, Data, unknown>, data: Data): Data {
  queryClient.setQueryData(queryKey, data);
  return data;
}

// Resolves once each screen showing one of the keys, or a key they start, has read it again, and once each read of them
// that was running has ended.
export async function markStale(queryClient: QueryClient, keys: readonly QueryKey[]): Promise<void> {
  await Promise.all(keys.map((queryKey) => markMatchingStale(queryClient, { queryKey })));
}

// The same for the keys that filters match, such as some files of a project. A read still running may have started before
// the change that marks its key, and its answer, older than the change, would end the mark. TanStack Query cancels such a
// read, but not the first one of a key, nor one that no screen shows. So a key being read is marked again after that read.
export async function markMatchingStale(queryClient: QueryClient, filters: MarkFilters): Promise<void> {
  const runningReads = queryClient.getQueryCache().findAll({ ...filters, fetchStatus: 'fetching' });
  await Promise.all([queryClient.invalidateQueries(filters), ...runningReads.map((query) => markAfterRead(queryClient, query))]);
}

// The second mark joins a read that runs by then, such as the one that another mark started: it started after every change
// that waited for the read before it.
async function markAfterRead(queryClient: QueryClient, marked: Query): Promise<void> {
  await marked.promise?.catch(() => undefined);
  await queryClient.invalidateQueries({ predicate: (query) => query === marked }, { cancelRefetch: false });
}

// Marks stale data that its screen reads again each time it shows, such as the history of Settings, without reading it:
// the change that marks it waits for no read, and the screen, mounted while hidden, reads it when it next shows.
export async function markForNextShow(queryClient: QueryClient, keys: readonly QueryKey[]): Promise<void> {
  await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey, refetchType: 'none' })));
}

// Forgets data that another account may no longer give, and why its last read failed. A screen that shows it reads it again
// as if for the first time.
export async function forget(queryClient: QueryClient, keys: readonly QueryKey[]): Promise<void> {
  await Promise.all(keys.map((queryKey) => queryClient.resetQueries({ queryKey })));
}

// A change that fails marks stale all it would have written or marked, as the main process can fail after changing part
// of it, then fails the same way.
export async function runChange<Result>(call: () => Promise<Result>, markOnFailure: () => Promise<unknown>): Promise<Result> {
  try {
    return await call();
  } catch (error) {
    await markOnFailure();
    throw error;
  }
}

// Calls findStaleKeys each time new data is written to the key, with what it held before, from the moment it holds
// data. A key removed, or collected while unused, is then compared with what it last held. It marks without waiting:
// a change of another context resolves before a screen reads the data it marks again. mark is markForNextShow for data
// that its screen reads on each show, and forget for data that its screen reads only once.
export function watchData<Data>(
  queryClient: QueryClient,
  queryKey: DataTag<QueryKey, Data, unknown>,
  findStaleKeys: (previous: Data, next: Data) => readonly QueryKey[],
  mark: (queryClient: QueryClient, keys: readonly QueryKey[]) => Promise<void> = markStale,
): () => void {
  const queryHash = hashKey(queryKey);
  let last = queryClient.getQueryData(queryKey);
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success' || event.query.queryHash !== queryHash) return;
    const previous = last;
    last = event.action.data as Data;
    if (previous !== undefined) void mark(queryClient, findStaleKeys(previous, last));
  });
}

// The same for each key that findKey recognises, such as each file of each project, with what the key held before, or
// undefined when it held nothing yet: a key first written, often by an event saying its data changed, may hold other
// data than its dependents were read from. Data written again unchanged marks nothing.
export function watchEachData<Found, Data>(
  queryClient: QueryClient,
  findKey: (queryKey: QueryKey) => Found | null,
  findStaleKeys: (found: Found, previous: Data | undefined, next: Data) => readonly QueryKey[],
): () => void {
  const lastByHash = new Map<string, Data>();
  for (const query of queryClient.getQueryCache().getAll()) {
    if (findKey(query.queryKey) !== null && query.state.data !== undefined) lastByHash.set(query.queryHash, query.state.data as Data);
  }
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    const found = findKey(event.query.queryKey as QueryKey);
    if (found === null) return;
    const previous = lastByHash.get(event.query.queryHash);
    const next = event.action.data as Data;
    lastByHash.set(event.query.queryHash, next);
    if (previous === undefined || !isSame(previous, next)) void markStale(queryClient, findStaleKeys(found, previous, next));
  });
}

export function isSame(left: unknown, right: unknown): boolean {
  return hashKey([left]) === hashKey([right]);
}
