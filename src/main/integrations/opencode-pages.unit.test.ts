import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { PAGE_SIZE, readPages } from './opencode-pages.ts';

describe('readPages', () => {
  itParam(
    'gives all of ${value.count} items in ${value.reads} reads, although the last page has a cursor too',
    [
      { count: 0, reads: 1 },
      { count: PAGE_SIZE - 1, reads: 1 },
      { count: PAGE_SIZE + 1, reads: 2 },
    ],
    async ({ count, reads }) => {
      const items = Array.from({ length: count }, (_, index) => index);
      const cursors: Array<string | undefined> = [];

      const read = await readPages(async (cursor) => {
        cursors.push(cursor);
        const end = Number(cursor ?? 0) + PAGE_SIZE;
        return { data: items.slice(end - PAGE_SIZE, end), cursor: { next: String(end) } };
      });

      assert.deepEqual({ read, reads: cursors.length }, { read: items, reads });
    },
  );
});
