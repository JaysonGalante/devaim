import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findPageNode } from '#shared/page-tree.ts';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { itParam } from '#test-support/it-param.ts';
import { type PageBase, buildIndexMarkdown, computeLocalState, setPageBases } from './page-tree.ts';

describe('computeLocalState', () => {
  itParam(
    'marks ${value.label} as ${value.expected}',
    [
      {
        label: 'an untouched page',
        node: generatePageNode(),
        contents: { localContent: 'a', syncedContent: 'a', hasRedrawnImage: false },
        expected: 'synced',
      },
      {
        label: 'a page whose image was drawn again',
        node: generatePageNode(),
        contents: { localContent: 'a', syncedContent: 'a', hasRedrawnImage: true },
        expected: 'changed',
      },
      {
        label: 'an edited page',
        node: generatePageNode(),
        contents: { localContent: 'b', syncedContent: 'a', hasRedrawnImage: false },
        expected: 'changed',
      },
      {
        label: 'an edited page also changed on Confluence',
        node: generatePageNode({ version: 4, baseVersion: 3 }),
        contents: { localContent: 'b', syncedContent: 'a', hasRedrawnImage: false },
        expected: 'conflict',
      },
      {
        label: 'an edited page that left Confluence after it changed there',
        node: generatePageNode({ version: 4, baseVersion: 3, hasLeft: true }),
        contents: { localContent: 'b', syncedContent: 'a', hasRedrawnImage: false },
        expected: 'left',
      },
      {
        label: 'a page that left Confluence and whose changes were just discarded',
        node: generatePageNode({ hasLeft: true }),
        contents: { localContent: 'a', syncedContent: 'a', hasRedrawnImage: false },
        expected: 'left',
      },
    ],
    ({ node, contents, expected }) => {
      const localState = computeLocalState(node, contents);

      assert.equal(localState, expected);
    },
  );
});

describe('setPageBases', () => {
  it('gives each page what its local changes started from, and forgets their state', () => {
    const changedPage = generatePageNode({ version: 5, localState: 'changed' });
    const root = generatePageNode({ version: 3, children: [changedPage] });
    const bases = new Map<string, PageBase>([
      [root.id, { baseVersion: 3, lossyElementCount: 0, imageHashes: {} }],
      [changedPage.id, { baseVersion: 4, lossyElementCount: 2, imageHashes: { 'flow.png': 'hash' } }],
    ]);

    const tree = setPageBases(root, bases);

    assert.deepEqual(findPageNode(tree, changedPage.id), {
      ...changedPage,
      baseVersion: 4,
      lossyElementCount: 2,
      imageHashes: { 'flow.png': 'hash' },
      localState: undefined,
    });
    assert.equal(findPageNode(tree, root.id)?.baseVersion, 3);
  });
});

describe('buildIndexMarkdown', () => {
  it('lists the tree as nested links', () => {
    const root = generatePageNode({ id: '100', title: 'Spec', children: [generatePageNode({ id: '101', title: 'Rights' })] });

    const index = buildIndexMarkdown(root);

    assert.equal(index, '# Confluence pages\n\n- [Spec](pages/100.md)\n  - [Rights](pages/101.md)\n');
  });

  it('tells the agent which pages left Confluence', () => {
    const root = generatePageNode({
      id: '100',
      title: 'Spec',
      children: [generatePageNode({ id: '101', title: 'Rights', hasLeft: true })],
    });

    const index = buildIndexMarkdown(root);

    assert.match(
      index,
      /\n {2}- \[Rights\]\(pages\/101\.md\) \(no longer under the linked Confluence page: kept for its local changes\)\n$/,
    );
  });
});
