import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { itParam } from '#test-support/it-param.ts';
import { findPageNode } from '../../../shared/page-tree.ts';
import { buildIndexMarkdown, computeLocalState, setBaseVersions } from './page-tree.ts';

describe('computeLocalState', () => {
  itParam(
    'marks ${value.label} as ${value.expected}',
    [
      { label: 'an untouched page', node: generatePageNode(), contents: { localContent: 'a', syncedContent: 'a' }, expected: 'synced' },
      { label: 'an edited page', node: generatePageNode(), contents: { localContent: 'b', syncedContent: 'a' }, expected: 'changed' },
      {
        label: 'an edited page also changed on Confluence',
        node: generatePageNode({ version: 4, baseVersion: 3 }),
        contents: { localContent: 'b', syncedContent: 'a' },
        expected: 'conflict',
      },
    ],
    ({ node, contents, expected }) => {
      const localState = computeLocalState(node, contents);

      assert.equal(localState, expected);
    },
  );
});

describe('setBaseVersions', () => {
  it('keeps the base version of the changed pages and moves the others to their latest version', () => {
    const changedPage = generatePageNode({ version: 5 });
    const root = generatePageNode({ version: 3, baseVersion: 2, children: [changedPage] });

    const tree = setBaseVersions(root, new Map([[changedPage.id, 4]]));

    assert.equal(findPageNode(tree, changedPage.id)?.baseVersion, 4);
    assert.equal(findPageNode(tree, root.id)?.baseVersion, 3);
  });
});

describe('buildIndexMarkdown', () => {
  it('lists the tree as nested links', () => {
    const root = generatePageNode({ id: '100', title: 'Spec', children: [generatePageNode({ id: '101', title: 'Rights' })] });

    const index = buildIndexMarkdown(root);

    assert.equal(index, '# Confluence pages\n\n- [Spec](pages/100.md)\n  - [Rights](pages/101.md)\n');
  });
});
