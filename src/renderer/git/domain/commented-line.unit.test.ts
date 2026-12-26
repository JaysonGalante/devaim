import { describe, expect, it } from 'vitest';
import { createLineFinder, isCommentable, readCommentedLine } from './commented-line.ts';
import { parseDiff } from './diff-lines.ts';

const readLines = (diff: string) => parseDiff(diff).lines;
const CHANGE = readLines('@@ -10,5 +10,6 @@\n start();\n-old();\n+one();\n+two();\n }\n end();\n\\ No newline at end of file\n');

// The diff of a new file with these lines, whose first line has this number.
const buildFile = (lines: readonly string[], start = 1) =>
  readLines(`@@ -0,0 +${String(start)},${String(lines.length)} @@\n${lines.map((line) => `+${line}\n`).join('')}`);

// Comments the line of a new file that has this text, then gives the text and the number of what is found in another diff.
function findAgain(commented: { lines: readonly string[]; index: number; start?: number }, next: ReturnType<typeof readLines>) {
  const line = readCommentedLine(buildFile(commented.lines, commented.start), commented.index + 1);
  if (!line) throw new Error('This line cannot be commented.');
  const index = createLineFinder(next)(line);
  const found = index === undefined ? undefined : next[index];
  return found && `${String(found.newNumber)} ${found.text}`;
}

const ONLY_ONE = { index: 0, count: 1 };

describe('readCommentedLine', () => {
  it.each([
    {
      what: 'an added line',
      index: 4,
      expected: { kind: 'added', text: 'two();', number: 12, before: ['one();', 'start();'], after: ['}', 'end();'], alike: ONLY_ONE },
    },
    {
      what: 'a removed line, in the file before the change',
      index: 2,
      expected: { kind: 'removed', text: 'old();', number: 11, before: ['start();'], after: ['}', 'end();'], alike: ONLY_ONE },
    },
    {
      what: 'an unchanged line',
      index: 1,
      expected: { kind: 'context', text: 'start();', number: 10, before: [], after: ['one();', 'two();', '}'], alike: ONLY_ONE },
    },
  ])('keeps $what, its number and the lines around it', ({ index, expected }) => {
    expect(readCommentedLine(CHANGE, index)).toEqual(expected);
  });

  it.each([
    { what: 'the header of a hunk', index: 0 },
    { what: 'what git says of the file', index: 7 },
    { what: 'a line that does not exist', index: 8 },
  ])('gives nothing for $what', ({ index }) => {
    expect(readCommentedLine(CHANGE, index)).toBeNull();
  });

  it('does not take the lines of another hunk for its neighbours', () => {
    const lines = readLines('@@ -1,2 +1,2 @@\n one();\n two();\n@@ -40,2 +40,2 @@\n three();\n four();\n');

    expect(readCommentedLine(lines, 4)).toMatchObject({ text: 'three();', before: [], after: ['four();'] });
  });
});

describe('a line like others', () => {
  it('keeps which one it was, in the file that has it', () => {
    const lines = readLines('@@ -1,3 +1,4 @@\n }\n-}\n+a();\n+}\n }\n');

    expect([1, 2, 4, 5].map((index) => readCommentedLine(lines, index)?.alike)).toEqual([
      { index: 0, count: 3 },
      { index: 1, count: 3 },
      { index: 1, count: 3 },
      { index: 2, count: 3 },
    ]);
  });
});

describe('isCommentable', () => {
  it('takes the lines of the file only', () => {
    expect(CHANGE.map((line) => `${line.kind} ${String(isCommentable(line))}`)).toEqual([
      'hunk false',
      'context true',
      'removed true',
      ...['added true', 'added true'],
      ...['context true', 'context true'],
      'meta false',
    ]);
  });
});

describe('createLineFinder', () => {
  const FILE = ['open();', 'check(cards);', 'archive(cards);', 'close();'];

  it.each([
    { what: 'the same diff', next: buildFile(FILE), expected: '3 archive(cards);' },
    { what: 'lines added above', next: buildFile(['// One.', '// Two.', ...FILE]), expected: '5 archive(cards);' },
    {
      what: 'the line above changed',
      next: buildFile(['open();', 'verify(cards);', 'archive(cards);', 'close();'], 8),
      expected: '10 archive(cards);',
    },
    {
      what: 'the line itself changed',
      next: buildFile(['open();', 'check(cards);', 'archiveAll(cards);', 'close();']),
      expected: undefined,
    },
    { what: 'nothing left', next: [], expected: undefined },
    {
      what: 'the same line elsewhere, with other lines around it',
      next: buildFile(['restore();', 'archive(cards);', 'log();'], 40),
      expected: undefined,
    },
    {
      what: 'most lines around it changed, when no other line has its text',
      next: buildFile(['begin();', 'verify(cards);', 'archive(cards);', 'close();']),
      expected: '3 archive(cards);',
    },
    {
      what: 'most lines around it changed, when another line has its text',
      next: buildFile(['begin();', 'verify(cards);', 'archive(cards);', 'close();', 'archive(cards);']),
      expected: undefined,
    },
    {
      what: 'every line around it changed, even with the same number',
      next: buildFile(['a();', 'b();', 'archive(cards);', 'c();']),
      expected: undefined,
    },
  ])('looks for a line in $what', ({ next, expected }) => {
    expect(findAgain({ lines: FILE, index: 2 }, next)).toBe(expected);
  });

  it('finds the line once it is committed, and an unchanged one in the next diff', () => {
    const context = readLines('@@ -1,4 +1,5 @@\n open();\n check(cards);\n archive(cards);\n+notify();\n close();\n');

    expect(findAgain({ lines: FILE, index: 2 }, context)).toBe('3 archive(cards);');
  });

  it('tells apart lines of the same text by the lines around them', () => {
    const blocks = ["it('one', () => {", '  run();', '});', "it('two', () => {", '  run();', '});'];

    expect(findAgain({ lines: blocks, index: 4 }, buildFile(["it('zero', () => {", '  run();', '});', ...blocks]))).toBe('8   run();');
  });

  describe('among lines that nothing else tells apart', () => {
    const block = ['if (isOpen) {', '  close();', '}'];
    const file = [...block, ...block, ...block];

    it.each([
      {
        what: 'takes the one of the same rank, even when another one is nearer',
        next: ['a();', 'b();', ...file],
        start: 1,
        expected: '10   close();',
      },
      {
        what: 'takes the one of the same number when there are more of them',
        next: [...file, ...block],
        start: 1,
        expected: '8   close();',
      },
      { what: 'takes none when it cannot tell', next: ['a();', ...file, ...block], start: 1, expected: undefined },
      {
        what: 'reads the number of the lines, not their place in the diff',
        next: [...file, ...block],
        start: 4,
        expected: '8   close();',
      },
    ])('$what', ({ next, start, expected }) => {
      expect(findAgain({ lines: file, index: 7 }, buildFile(next, start))).toBe(expected);
    });
  });

  it.each([
    { what: 'a bracket around it is not enough', around: ['}', '{'], other: ['}', '{'], expected: undefined },
    { what: 'a number around it tells the place', around: ['42,', '43,'], other: ['42,', '43,'], expected: '3 run();' },
    { what: 'a word in another alphabet around it tells the place', around: ['日本', 'été'], other: ['日本', 'été'], expected: '3 run();' },
  ])('knows that $what', ({ around: [above = '', below = ''], other: [otherAbove = '', otherBelow = ''], expected }) => {
    const file = ['open();', above, 'run();', below, 'close();'];
    const next = ['begin();', otherAbove, 'run();', otherBelow, 'stop();', 'run();'];

    expect(findAgain({ lines: file, index: 2 }, buildFile(next))).toBe(expected);
  });

  it('does not follow a bracket on one line around it, even when it is the only one', () => {
    const file = ['if (isOpen) {', '  close();', '}', 'log();', 'end();'];

    expect(findAgain({ lines: file, index: 2 }, buildFile(['if (isShut) {', '  open();', '}', 'log();', 'stop();']))).toBeUndefined();
  });

  it('does not take a bracket for a neighbour that tells a place', () => {
    const next = buildFile(['other(', ');', '}', ');', '}'], 60);

    expect(findAgain({ lines: ['first();', ');', '}'], index: 2 }, next)).toBeUndefined();
  });

  it('finds the only line of a file wherever it goes', () => {
    expect(findAgain({ lines: ['export {};'], index: 0 }, buildFile(['// A license.', 'export {};']))).toBe('2 export {};');
  });

  it('stays on the line of the same rank when a line around it changes, and another one has more of the same lines', () => {
    const block = (check: string) => ['test(() => {', '  open();', '  run();', check, '  close();', '});'];
    const [before, after] = [block('  check();'), block('  verify();')];

    expect(findAgain({ lines: [...before, ...before], index: 2 }, buildFile([...after, ...before]))).toBe('3   run();');
  });

  it('looks for an unchanged line in the file after the change, where the agent can move it', () => {
    const unchanged = readCommentedLine(readLines('@@ -1,3 +1,3 @@\n open();\n keep();\n close();\n'), 2);
    const next = readLines('@@ -1,3 +1,3 @@\n open();\n-keep();\n-close();\n+close();\n+keep();\n');
    if (!unchanged) throw new Error('This line can be commented.');

    expect(createLineFinder(next)(unchanged)).toBeUndefined();
  });

  it('looks for a removed line in the file before the change only', () => {
    const removed = readCommentedLine(CHANGE, 2);
    const added = readCommentedLine(CHANGE, 3);
    if (!removed || !added) throw new Error('These lines can be commented.');
    const swapped = readLines('@@ -10,3 +10,3 @@\n start();\n-one();\n+old();\n }\n');

    expect({
      removed: createLineFinder(CHANGE)(removed),
      removedOnceAdded: createLineFinder(swapped)(removed),
      addedOnceRemoved: createLineFinder(swapped)(added),
    }).toEqual({ removed: 2, removedOnceAdded: undefined, addedOnceRemoved: undefined });
  });
});
