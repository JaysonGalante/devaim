import type { QueryClient, QueryKey } from '@tanstack/vue-query';
import { vi } from 'vitest';

// Records each key that the code marks stale or forgets with no query under it, such as a key of another context the
// test did not seed: a mark that a test reading only its seeded keys would not see. A mark of every key counts too. So
// a test seeds every key the code may mark or forget, even one it forgets rightly, such as the log of a deleted task.
export function recordMarksOutside(queryClient: QueryClient): () => QueryKey[] {
  const outside: QueryKey[] = [];
  // Vue Query also takes filters as a ref or a getter; the queries of the window pass them as they are.
  const record = (filters: unknown) => {
    const plain = filters as Parameters<ReturnType<QueryClient['getQueryCache']>['findAll']>[0];
    if (!plain?.queryKey || queryClient.getQueryCache().findAll(plain).length === 0) outside.push(plain?.queryKey ?? []);
  };
  const invalidate = queryClient.invalidateQueries.bind(queryClient);
  const remove = queryClient.removeQueries.bind(queryClient);
  vi.spyOn(queryClient, 'invalidateQueries').mockImplementation((filters, options) => {
    record(filters);
    return invalidate(filters, options);
  });
  vi.spyOn(queryClient, 'removeQueries').mockImplementation((filters) => {
    record(filters);
    remove(filters);
  });
  return () => outside;
}
