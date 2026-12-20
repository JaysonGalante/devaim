import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markStale, runChange } from '#renderer/shared/cache/index.ts';
import type { NewMemory } from '#shared/contract';
import type { MemoryGateway } from './ports.ts';

export interface MemoryData {
  queryClient: QueryClient;
  memories: MemoryGateway;
}

const MEMORIES_KEY = ['memories'] as const;
const LIST_KEY = [...MEMORIES_KEY, 'list'] as const;

function buildMemoryKey(fileName: string) {
  return [...MEMORIES_KEY, 'memory', fileName] as const;
}

// Each is read again each time it is asked for: the agents write the memories outside devaim.

// The folder of the memories, and each memory, the last changed first.
export function memoriesQuery(memories: MemoryGateway) {
  return queryOptions({ queryKey: LIST_KEY, queryFn: () => memories.listMemories() });
}

// The content of the file of a memory.
export function memoryQuery(memories: MemoryGateway, fileName: string) {
  return queryOptions({ queryKey: buildMemoryKey(fileName), queryFn: () => memories.readMemory(fileName) });
}

// Settings → Memories reads the memories again each time it is shown: the agents write them outside devaim.
export async function readMemoriesAgain(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [LIST_KEY]);
}

// The content of a memory as the user opens it to edit it, read again each time: an agent may have changed it. A read
// of the same memory that is still running gives its answer.
export async function readMemoryToEdit({ queryClient, memories }: MemoryData, fileName: string): Promise<string> {
  return queryClient.query({ ...memoryQuery(memories, fileName), staleTime: 0 });
}

// The memories and the content of each, which a change of another context can add, such as an import. Settings →
// Memories reads them each time it is shown, and opens a memory reading it: this marks them stale without reading them,
// so the change waits for no read, even while Settings → Memories stays mounted, hidden.
export async function markMemoriesStale(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: MEMORIES_KEY, refetchType: 'none' });
}

// No change returns the memories: each marks stale the memory it writes, creates or deletes, and the list, which shows
// the date, the name, the description and the type of each. Deleting a memory the user does not confirm answers false
// and leaves the cache as it was. A change that fails marks stale all it would have marked: every memory, for a memory
// created under a file name the main process did not tell.

export async function writeMemory({ queryClient, memories }: MemoryData, fileName: string, content: string): Promise<void> {
  const markMemory = () => markStale(queryClient, [LIST_KEY, buildMemoryKey(fileName)]);
  await runChange(() => memories.writeMemory(fileName, content), markMemory);
  await markMemory();
}

// The file name of the memory created.
export async function createMemory({ queryClient, memories }: MemoryData, memory: NewMemory): Promise<string> {
  const fileName = await runChange(
    () => memories.createMemory(memory),
    () => markStale(queryClient, [MEMORIES_KEY]),
  );
  await markStale(queryClient, [LIST_KEY, buildMemoryKey(fileName)]);
  return fileName;
}

export async function deleteMemory({ queryClient, memories }: MemoryData, fileName: string): Promise<boolean> {
  const markMemory = () => markStale(queryClient, [LIST_KEY, buildMemoryKey(fileName)]);
  const isDeleted = await runChange(() => memories.deleteMemory(fileName), markMemory);
  if (isDeleted) await markMemory();
  return isDeleted;
}
