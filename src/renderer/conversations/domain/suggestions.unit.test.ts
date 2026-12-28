import { describe, expect, it } from 'vitest';
import type { CommandChoice } from '#shared/contract';
import { complete, describeFile, filterCommands, findAgentName, findTrigger } from './suggestions.ts';

// The caret is where the bar is.
function readCaret(marked: string): [text: string, caret: number] {
  return [marked.replace('|', ''), marked.indexOf('|')];
}

describe('findTrigger', () => {
  it.each([
    { typed: '/|', trigger: { kind: 'command', query: '', start: 0, end: 1 } },
    { typed: '/rev|', trigger: { kind: 'command', query: 'rev', start: 0, end: 4 } },
    { typed: '/re|view the tests', trigger: { kind: 'command', query: 're', start: 0, end: 3 } },
    { typed: '@|', trigger: { kind: 'file', query: '', start: 0, end: 1 } },
    { typed: 'Fix @src/co|', trigger: { kind: 'file', query: 'src/co', start: 4, end: 11 } },
    { typed: 'Fix (@co|)', trigger: { kind: 'file', query: 'co', start: 5, end: 8 } },
    { typed: '/review @co|', trigger: { kind: 'file', query: 'co', start: 8, end: 11 } },
    { typed: 'One\n@co|', trigger: { kind: 'file', query: 'co', start: 4, end: 7 } },
  ])('finds what the user types in "$typed"', ({ typed, trigger }) => {
    expect(findTrigger(...readCaret(typed))).toEqual(trigger);
  });

  it.each(['|', 'Fix it|', '/review |', 'Run /rev|', ' /rev|', 'me@co|', '@co |', '|@co', '|/rev'])('finds nothing in "%s"', (typed) => {
    expect(findTrigger(...readCaret(typed))).toBeNull();
  });
});

describe('filterCommands', () => {
  const commands = ['code-review', 'Review', 'init'].map((name): CommandChoice => ({ kind: 'command', name, description: '' }));

  it.each([
    { query: '', names: ['code-review', 'Review', 'init'] },
    { query: 'rev', names: ['Review', 'code-review'] },
    { query: 'INI', names: ['init'] },
    { query: 'nope', names: [] },
  ])('gives $names for "$query"', ({ query, names }) => {
    expect(filterCommands(commands, query).map(({ name }) => name)).toEqual(names);
  });
});

describe('complete', () => {
  it.each([
    { typed: '/rev|', choice: '/review', expected: '/review |' },
    { typed: 'Fix @co|, then test', choice: '@src/count.ts', expected: 'Fix @src/count.ts |, then test' },
    { typed: 'Fix @co| now', choice: '@src/count.ts', expected: 'Fix @src/count.ts| now' },
    { typed: 'Fix @co|\nThanks', choice: '@src/count.ts', expected: 'Fix @src/count.ts |\nThanks' },
    { typed: 'See @sr|', choice: '@src/', expected: 'See @src/|' },
  ])('puts $choice in "$typed"', ({ typed, choice, expected }) => {
    const [text, caret] = readCaret(typed);
    const trigger = findTrigger(text, caret);
    if (!trigger) throw new Error('Nothing to complete.');

    const completed = complete(text, trigger, choice);

    // After a space that was there, the caret goes past it.
    const [expectedText, expectedCaret] = readCaret(expected);
    expect(completed.text).toBe(expectedText);
    expect(completed.caret).toBe(typed.endsWith('| now') ? expectedCaret + 1 : expectedCaret);
  });
});

describe('describeFile', () => {
  it.each([
    { file: { kind: 'file', path: 'src/shared/count.ts' }, name: 'count.ts', folder: 'src/shared' },
    { file: { kind: 'file', path: 'README.md' }, name: 'README.md', folder: '' },
    { file: { kind: 'folder', path: 'src/shared/' }, name: 'shared/', folder: 'src' },
  ] as const)('tells $name from its folder', ({ file, name, folder }) => {
    expect(describeFile(file)).toEqual({ name, folder });
  });
});

describe('findAgentName', () => {
  it.each([
    { agentId: 'plan', name: 'Planner' },
    { agentId: 'build', name: 'Build' },
  ])('gives $name for $agentId', ({ agentId, name }) => {
    expect(findAgentName([{ id: 'plan', name: 'Planner', description: '' }], agentId)).toBe(name);
  });
});
