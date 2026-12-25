import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { findFirstPage, findPageNode } from './page-tree.ts';

const DEEP = generatePageNode({ id: '111' });
const CHILD = generatePageNode({ id: '11', children: [DEEP] });
const OTHER = generatePageNode({ id: '12' });
const ROOT = generatePageNode({ id: '1', children: [CHILD, OTHER] });

describe('findPageNode', () => {
  itParam(
    'finds the page ${value.pageId} at any depth',
    [
      { pageId: '1', expected: ROOT },
      { pageId: '111', expected: DEEP },
      { pageId: '12', expected: OTHER },
      { pageId: '13', expected: null },
    ],
    ({ pageId, expected }) => {
      assert.equal(findPageNode(ROOT, pageId), expected);
    },
  );
});

describe('findFirstPage', () => {
  it('gives a page before its subpages, and these before the pages after it', () => {
    const seen: string[] = [];

    const found = findFirstPage(ROOT, ({ id }) => {
      seen.push(id);
      return false;
    });

    assert.deepEqual({ found, seen }, { found: null, seen: ['1', '11', '111', '12'] });
  });
});
