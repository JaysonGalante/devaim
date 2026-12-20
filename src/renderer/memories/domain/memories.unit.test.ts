import { describe, expect, it } from 'vitest';
import { generateMemorySummary } from '#test-support/generators/memory.ts';
import { describeMemoryTitle, findMemories } from './memories.ts';

describe('describeMemoryTitle', () => {
  it.each([
    { label: 'the name in its header', name: 'keep-ci-green', title: 'keep-ci-green' },
    { label: 'its file name, when its header has no name', name: null, title: 'notes.md' },
  ])('names a memory by $label', ({ name, title }) => {
    expect(describeMemoryTitle(generateMemorySummary({ fileName: 'notes.md', name }))).toBe(title);
  });
});

describe('findMemories', () => {
  const ci = generateMemorySummary({ fileName: 'keep-ci-green.md', name: 'keep-ci-green', description: 'Run the checks first' });
  const notes = generateMemorySummary({ fileName: 'release-notes.md', name: null, description: 'How to write them' });

  it.each([
    { label: 'by the name', query: 'CI-GREEN', found: ['keep-ci-green.md'] },
    { label: 'by the description, the spaces around the query aside', query: '  checks ', found: ['keep-ci-green.md'] },
    { label: 'by the file name the list shows for a memory with no name', query: 'release-notes', found: ['release-notes.md'] },
    { label: 'none for a query that no title or description holds', query: 'null', found: [] },
    { label: 'all, in their order, for a blank query', query: ' ', found: ['keep-ci-green.md', 'release-notes.md'] },
  ])('finds the memories $label', ({ query, found }) => {
    expect(findMemories([ci, notes], query).map(({ fileName }) => fileName)).toEqual(found);
  });
});
