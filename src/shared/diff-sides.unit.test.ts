import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { readDiffLines } from './diff-lines.ts';
import { placeTokens, readDiffSides } from './diff-sides.ts';

const WHOLE_FILE = 'diff --git a/one.ts b/one.ts\n--- a/one.ts\n+++ b/one.ts\n@@ -1,4 +1,4 @@\n top\n-old\n+new\n+-- more\n\n-last\n';

const listLines = (diff: string) => [...readDiffLines(diff)];

// The tokens of a file, one for each word, with the file that they come from.
const tokenize = (side: string, code: string) => code.split('\n').map((line) => line.split(/(?<= )/).map((text) => ({ text, side })));

describe('the two files of a diff', () => {
  it('have their lines, without the signs, the headers and what git says of them', () => {
    const { before, after } = readDiffSides(`${WHOLE_FILE}\\ No newline at end of file\n`);

    assert.deepEqual({ before, after }, { before: 'top\nold\n\nlast', after: 'top\nnew\n-- more\n' });
  });

  it('are read to their end, further than the lines that the diff shows', () => {
    const { after } = readDiffSides(`@@ -0,0 +1,5000 @@\n${'+a line\n'.repeat(5000)}`);

    assert.equal(after.split('\n').length, 5000);
  });

  itParam(
    'are empty where there is none: ${value.what}',
    [
      { what: 'a new file', diff: '@@ -0,0 +1 @@\n+new\n', sides: { before: '', after: 'new' } },
      { what: 'a deleted file', diff: '@@ -1 +0,0 @@\n-old\n', sides: { before: 'old', after: '' } },
      { what: 'an image', diff: 'diff --git a/a.png b/a.png\nBinary files differ\n', sides: { before: '', after: '' } },
      { what: 'nothing', diff: '', sides: { before: '', after: '' } },
    ],
    ({ diff, sides }) => {
      assert.deepEqual(readDiffSides(diff), sides);
    },
  );
});

describe('the tokens of the lines of a diff', () => {
  it('come from the file that has the line: the one before for a removed line, the one after for the others', () => {
    const lines = listLines('@@ -20,3 +30,3 @@ top\n kept line\n-old line\n+new line\n\\ No newline at end of file\n');
    const buildFile = (length: number, texts: Record<number, string>) => Array.from({ length }, (_, index) => texts[index + 1] ?? '');
    const sides = {
      before: tokenize('before', buildFile(25, { 20: 'kept line', 21: 'old line' }).join('\n')),
      after: tokenize('after', buildFile(35, { 30: 'kept line', 31: 'new line' }).join('\n')),
    };

    const tokens = placeTokens(lines, sides);

    assert.deepEqual(
      tokens.map((line) => line?.map(({ text, side }) => `${side}:${text}`)),
      [undefined, ['after:kept ', 'after:line'], ['before:old ', 'before:line'], ['after:new ', 'after:line'], undefined],
    );
  });

  it('stop after 60,000, as in a long list of numbers, and leave the lines after them plain', () => {
    const line = '1 '.repeat(500);
    const code = Array.from({ length: 121 }, () => line);
    const lines = listLines(`@@ -0,0 +1,121 @@\n${code.map((text) => `+${text}\n`).join('')}`);

    const tokens = placeTokens(lines, {
      before: [],
      after: code.map((text) => Array.from({ length: 500 }, () => ({ text: text.slice(0, 2) }))),
    });

    assert.deepEqual(
      tokens.map((words) => words?.length),
      [undefined, ...Array.from({ length: 120 }, () => 500), undefined],
    );
  });

  it('are none for a line that the file does not have any more, and those of the others stay', () => {
    const lines = listLines('@@ -1,2 +1,3 @@\n kept\n+new\n last\n');

    const tokens = placeTokens(lines, { before: [], after: tokenize('after', 'kept\nnewer') });

    assert.deepEqual(
      tokens.map((line) => line?.[0]?.text),
      [undefined, 'kept', undefined, undefined],
    );
  });
});
