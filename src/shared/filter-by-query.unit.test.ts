import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { filterByQuery } from './filter-by-query.ts';

const SESSIONS = [
  { title: 'Scheduled: Monday release', folder: '/Users/demo/code/acme' },
  { title: 'Untitled session', folder: '/Users/demo/code/billing' },
  { title: "L'été de Rosé '84", folder: '/srv' },
];

describe('filterByQuery', () => {
  itParam(
    'keeps ${value.expected.length} item(s) for the query "${value.query}"',
    [
      { query: 'monday', expected: ['Scheduled: Monday release'] },
      { query: '  BILLING ', expected: ['Untitled session'] },
      { query: 'demo/code', expected: ['Scheduled: Monday release', 'Untitled session'] },
      { query: 'rose 84', expected: ["L'été de Rosé '84"] },
      { query: 'l’ÉTE', expected: ["L'été de Rosé '84"] },
      { query: "'", expected: ['Scheduled: Monday release', 'Untitled session', "L'été de Rosé '84"] },
      { query: 'nothing like this', expected: [] },
      { query: '   ', expected: ['Scheduled: Monday release', 'Untitled session', "L'été de Rosé '84"] },
    ],
    ({ query, expected }) => {
      const shown = filterByQuery(SESSIONS, query, (session) => `${session.title} ${session.folder}`);

      assert.deepEqual(
        shown.map(({ title }) => title),
        expected,
      );
    },
  );

  itParam(
    'keeps the letters apart that only a mark tells apart, outside the Latin ones: ${value.query}',
    [
      { query: 'バグ', titles: ['バグを直す', 'パグの写真', 'ハクション'], expected: ['バグを直す'] },
      { query: 'ハ', titles: ['バグを直す', 'ハクション'], expected: ['ハクション'] },
      { query: 'कुल', titles: ['कुल', 'कल'], expected: ['कुल'] },
      { query: '가', titles: ['가방', '각도'], expected: ['가방'] },
    ],
    ({ query, titles, expected }) => {
      assert.deepEqual(
        filterByQuery(titles, query, (title) => title),
        expected,
      );
    },
  );

  it('gives a new list for a blank query, which the caller may change', () => {
    const shown = filterByQuery(SESSIONS, '', (session) => session.title);

    assert.notEqual(shown, SESSIONS);
  });
});
