import type { MemoryList, MemorySummary } from '#shared/contract';
import { generateNumber } from './sequence.ts';

// A memory of the memories folder, as the list of Settings → Memories shows it.
export function generateMemorySummary(overrides: Partial<MemorySummary> = {}): MemorySummary {
  const number = generateNumber();
  return {
    fileName: `memory-${number}.md`,
    name: `memory-${number}`,
    description: `What memory ${number} is about`,
    type: 'feedback',
    modifiedAt: '2026-12-19T10:00:00.000Z',
    ...overrides,
  };
}

// The memories folder and its memories, the last changed first.
export function generateMemoryList(overrides: Partial<MemoryList> = {}): MemoryList {
  return {
    directory: '/home/demo/.config/devaim/memories',
    memories: [generateMemorySummary(), generateMemorySummary()],
    ...overrides,
  };
}
