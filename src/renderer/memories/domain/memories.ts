import type { MemorySummary } from '#shared/contract';
import { filterByQuery } from '#shared/filter-by-query.ts';

// What the editor of Settings → Memories shows. Each memory opened and each form of a new memory has an id of its own,
// so that what a change made from one of them ends with never reaches another.
export type MemoryEditorState =
  // Nothing open yet, or the memory open was deleted.
  | { readonly kind: 'empty'; readonly isDeleted: boolean }
  // The form of a new memory, drawn afresh each time the user asks for it, with why the last create failed, and how
  // many failed, so that a screen reader hears a failure again in the same words.
  | { readonly kind: 'new'; readonly id: number; readonly createError: Error | null; readonly failures: number }
  // A memory open: what the list said of it when the user opened it, when its content was read, and how the last save
  // or deletion ended, until the next one ends: saved, or why it failed, and how many ended, so that a screen reader
  // hears an outcome again in the same words.
  | {
      readonly kind: 'open';
      readonly id: number;
      readonly memory: MemorySummary;
      readonly readAt: number;
      readonly outcome: 'saved' | Error | null;
      readonly outcomes: number;
    }
  // A memory whose content could not be read as the user opened it.
  | { readonly kind: 'unreadable'; readonly id: number; readonly memory: MemorySummary; readonly error: unknown };

// The title the list shows for a memory: the name in its header, or else its file name.
export function describeMemoryTitle(memory: MemorySummary): string {
  return memory.name ?? memory.fileName;
}

// The memories whose title or description holds the query, as the list shows them.
export function findMemories(memories: readonly MemorySummary[], query: string): MemorySummary[] {
  return filterByQuery(memories, query, (memory) => `${describeMemoryTitle(memory)} ${memory.description}`);
}
