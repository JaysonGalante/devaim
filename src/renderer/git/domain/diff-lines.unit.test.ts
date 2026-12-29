import { describe, expect, it } from 'vitest';
import { type DiffLineKind, findLineSign } from '#shared/diff-lines.ts';
import { text } from '#shared/i18n/text.ts';
import { countNumberDigits, describeHiddenLines, describeLineSign, describeLinesLeft, parseDiff } from './diff-lines.ts';

// Each line as its kind, its number before and after the change, then its text.
const listLines = (diff: string) =>
  parseDiff(diff).lines.map((line) => `${line.kind} ${String(line.oldNumber ?? '-')} ${String(line.newNumber ?? '-')} |${line.text}`);

describe('parseDiff', () => {
  it('numbers each line in the file before and after the change, hunk by hunk', () => {
    const diff = [
      'diff --git a/query.sql b/query.sql',
      'index 1a2b3c4..5d6e7f8 100644',
      '--- a/query.sql',
      '+++ b/query.sql',
      '@@ -12,4 +12,5 @@ select',
      ' select 1;',
      '-select 2;',
      '+select 3;',
      '+select 4;',
      ' ',
      '@@ -40 +41,2 @@',
      ' last',
      '+  indented',
      '',
    ].join('\n');

    expect(listLines(diff)).toEqual([
      'hunk - - |@@ -12,4 +12,5 @@ select',
      'context 12 12 |select 1;',
      'removed 13 - |select 2;',
      'added - 13 |select 3;',
      'added - 14 |select 4;',
      'context 14 15 |',
      'hunk - - |@@ -40 +41,2 @@',
      'context 40 41 |last',
      'added - 42 |  indented',
    ]);
  });

  it('keeps what a header says beside the name of the file', () => {
    const diff = [
      'diff --git a/one.ts b/two.ts',
      'old mode 100644',
      'new mode 100755',
      'similarity index 66%',
      'rename from one.ts',
      'rename to two.ts',
      'index 71ac1b5..8300d45',
      'Binary files a/one.ts and b/two.ts differ',
    ].join('\n');

    expect(listLines(diff)).toEqual([
      'meta - - |old mode 100644',
      'meta - - |new mode 100755',
      'meta - - |similarity index 66%',
      'meta - - |rename from one.ts',
      'meta - - |rename to two.ts',
      'meta - - |Binary files a/one.ts and b/two.ts differ',
    ]);
  });

  it('takes a removed "-- comment" and an added "++ sum" for the text they are, and what follows for the next header', () => {
    const diff = [
      ...['diff --git a/a b/a', '@@ -1 +1 @@', '--- comment', '+++ sum', '\\ No newline at end of file'],
      ...['diff --git a/a b/a', 'new file mode 100644', '--- /dev/null', '+++ b/a', '@@ -0,0 +1 @@', '+one'],
    ].join('\n');

    expect(listLines(diff)).toEqual([
      'hunk - - |@@ -1 +1 @@',
      'removed 1 - |-- comment',
      'added - 1 |++ sum',
      'meta - - |\\ No newline at end of file',
      'meta - - |new file mode 100644',
      'hunk - - |@@ -0,0 +1 @@',
      'added - 1 |one',
    ]);
  });

  it('numbers an empty line that git writes without its space', () => {
    expect(listLines('@@ -1,3 +1,3 @@\n one\n\n-two\n+2')).toEqual([
      'hunk - - |@@ -1,3 +1,3 @@',
      'context 1 1 |one',
      'context 2 2 |',
      'removed 3 - |two',
      'added - 3 |2',
    ]);
  });

  it('has no line for an empty diff', () => {
    expect(parseDiff('')).toEqual({ lines: [], left: 0 });
  });

  it.each([
    { count: 3, shown: 4, left: 0 },
    { count: 3999, shown: 4000, left: 0 },
    { count: 4000, shown: 4000, left: 1 },
    { count: 4500, shown: 4000, left: 501 },
  ])('draws at most 4,000 lines, the start of the hunk among them, and counts the ones left of $count', ({ count, shown, left }) => {
    const added = Array.from({ length: count }, (_, index) => `+line ${String(index + 1)}\n`).join('');

    const parsed = parseDiff(`diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -0,0 +1,${String(count)} @@\n${added}`);

    expect({ shown: parsed.lines.length, last: parsed.lines.at(-1)?.newNumber, left: parsed.left }).toEqual({
      shown,
      last: shown - 1,
      left,
    });
  });
});

describe('countNumberDigits', () => {
  it.each([
    { hunk: '@@ -8 +8 @@\n-old\n+new', digits: 1 },
    { hunk: '@@ -99,2 +9 @@\n-one\n-two', digits: 3 },
    { hunk: '@@ -9 +1000 @@\n+new', digits: 4 },
    { hunk: 'old mode 100644', digits: 1 },
  ])('counts those of the highest number, before or after the change: $digits', ({ hunk, digits }) => {
    expect(countNumberDigits(parseDiff(hunk).lines)).toBe(digits);
  });
});

describe('the words of a diff', () => {
  it.each<{ kind: DiffLineKind; sign: string; meaning: ReturnType<typeof text> | null }>([
    { kind: 'added', sign: '+', meaning: text('projects.changes.addedLine') },
    { kind: 'removed', sign: '−', meaning: text('projects.changes.removedLine') },
    { kind: 'context', sign: '', meaning: null },
    { kind: 'hunk', sign: '', meaning: null },
    { kind: 'meta', sign: '', meaning: null },
  ])('gives its sign to a line: $kind', ({ kind, sign, meaning }) => {
    expect({ sign: findLineSign(kind), meaning: describeLineSign(kind) }).toEqual({ sign, meaning });
  });

  it.each([
    { count: 1, expected: text('projects.changes.moreLine') },
    { count: 2, expected: text('projects.changes.moreLines', { count: 2 }) },
  ])('says how many lines are left: $count', ({ count, expected }) => {
    expect(describeLinesLeft(count)).toEqual(expected);
  });
});

describe('describeHiddenLines', () => {
  it.each([
    { count: 1, expected: text('projects.changes.showMoreLine') },
    { count: 2, expected: text('projects.changes.showMoreLines', { count: 2 }) },
  ])('offers the lines that do not show yet: $count', ({ count, expected }) => {
    expect(describeHiddenLines(count)).toEqual(expected);
  });
});
