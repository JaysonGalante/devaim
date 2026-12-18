import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markStale, runChange, write } from '#renderer/shared/cache/index.ts';
import type { MemoryList, NewMemory } from '#shared/contract';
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

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.

export async function readMemories({ queryClient, memories }: MemoryData): Promise<MemoryList> {
  return write(queryClient, memoriesQuery(memories).queryKey, await memories.listMemories());
}

export async function readMemory({ queryClient, memories }: MemoryData, fileName: string): Promise<string> {
  return write(queryClient, memoryQuery(memories, fileName).queryKey, await memories.readMemory(fileName));
}

// The memories and the content of each, which a change of another context can add, such as an import.
export async function markMemoriesStale(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [MEMORIES_KEY]);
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
    () => markMemoriesStale(queryClient),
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
