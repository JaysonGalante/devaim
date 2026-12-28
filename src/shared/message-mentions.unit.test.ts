import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { findMention } from './message-mentions.ts';

describe('findMention', () => {
  itParam(
    'finds ${value.name} at ${value.start} in "${value.message}"',
    [
      { message: '@src/count.ts', name: '@src/count.ts', start: 0 },
      { message: 'Fix @src/count.ts, then test.', name: '@src/count.ts', start: 4 },
      { message: 'Fix (@src/count.ts).', name: '@src/count.ts', start: 5 },
      { message: 'Fix @src/count.ts.', name: '@src/count.ts', start: 4 },
      { message: 'Fix @src/count.ts\nnow', name: '@src/count.ts', start: 4 },
      { message: 'Not @src/count.ts.bak but @src/count.ts', name: '@src/count.ts', start: 26 },
      { message: 'Fix @my notes/a b.md', name: '@my notes/a b.md', start: 4 },
      { message: 'Look in @src/', name: '@src/', start: 8 },
      { message: 'Fix @count (1).ts', name: '@count (1).ts', start: 4 },
    ],
    ({ message, name, start }) => {
      const mention = findMention(message, name);

      assert.deepEqual(mention, { start, end: start + name.length, text: name });
    },
  );

  itParam(
    'finds nothing in "${value}"',
    ['', 'Fix src/count.ts', 'Fix @src/count.tsx', 'Fix me@src/count.ts', '@src/count.ts/more'],
    (message) => {
      const mention = findMention(message, '@src/count.ts');

      assert.equal(mention, null);
    },
  );
});
