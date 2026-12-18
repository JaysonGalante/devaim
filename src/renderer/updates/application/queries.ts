import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markStale, runChange, write } from '#renderer/shared/cache/index.ts';
import type { UpdateState } from '#shared/contract';
import type { UpdateGateway } from './ports.ts';

export interface UpdateData {
  queryClient: QueryClient;
  updates: UpdateGateway;
}

const STATE_KEY = ['updates', 'state'] as const;

// The version of devaim, and the last check for a newer release, read again each time it is asked for. Downloading
// the newer release keeps nothing: the old window calls the gateway itself.
export function updateStateQuery(updates: UpdateGateway) {
  return queryOptions({ queryKey: STATE_KEY, queryFn: () => updates.fetchUpdateState() });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.
export async function readUpdateState({ queryClient, updates }: UpdateData): Promise<UpdateState> {
  return write(queryClient, updateStateQuery(updates).queryKey, await updates.fetchUpdateState());
}

// Writes the state that updateChecked carries after each check, the window's or the main process's own, until the
// returned function is called.
export function connectUpdates({ queryClient, updates }: UpdateData): () => void {
  return updates.onUpdateChecked((state) => {
    write(queryClient, updateStateQuery(updates).queryKey, state);
  });
}

// Checking writes the state the main process returns, and marks it stale when it fails.
export async function checkForUpdate({ queryClient, updates }: UpdateData): Promise<UpdateState> {
  const state = await runChange(
    () => updates.checkForUpdate(),
    () => markStale(queryClient, [STATE_KEY]),
  );
  return write(queryClient, updateStateQuery(updates).queryKey, state);
}
