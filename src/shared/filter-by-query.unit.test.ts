import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { filterByQuery } from './filter-by-query.ts';

const SESSIONS = [
  { title: 'Scheduled: Monday release', folder: '/Users/demo/code/acme' },
  { title: 'Untitled session', folder: '/Users/demo/code/billing' },
];

describe('filterByQuery', () => {
  itParam(
    'keeps ${value.expected.length} item(s) for the query "${value.query}"',
    [
      { query: 'monday', expected: ['Scheduled: Monday release'] },
      { query: '  BILLING ', expected: ['Untitled session'] },
      { query: 'demo/code', expected: ['Scheduled: Monday release', 'Untitled session'] },
      { query: 'nothing like this', expected: [] },
      { query: '   ', expected: ['Scheduled: Monday release', 'Untitled session'] },
    ],
    ({ query, expected }) => {
      const shown = filterByQuery(SESSIONS, query, (session) => `${session.title} ${session.folder}`);

      assert.deepEqual(
        shown.map(({ title }) => title),
        expected,
      );
    },
  );

  it('gives a new list for a blank query, which the caller may change', () => {
    const shown = filterByQuery(SESSIONS, '', (session) => session.title);

    assert.notEqual(shown, SESSIONS);
  });
});
