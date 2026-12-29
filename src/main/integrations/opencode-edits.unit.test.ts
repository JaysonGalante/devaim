import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type DoneCall, listFileEdits } from './opencode-edits.ts';

const DIRECTORY = '/worktrees/project';
const HUNKS = '@@ -1,2 +1,2 @@\n-export const a = 1;\n+export const a = 2;\n export const b = 2;\n';
const NAMES = 'Index: count.ts\n===================================================================\n--- count.ts\n+++ count.ts\n';
const FILE = { file: 'src/count.ts', patch: NAMES + HUNKS, status: 'modified', additions: 1, deletions: 1 };

describe('listFileEdits', () => {
  it('gives each file that a tool changed, with its whole path and its hunks', () => {
    const files = [
      FILE,
      { file: '/elsewhere/far.ts', patch: '--- far.ts\n+++ far.ts\n@@ -1,1 +0,0 @@\n-1\n', status: 'deleted', additions: 0, deletions: 1 },
      { file: 'empty.ts', patch: '--- empty.ts\n+++ empty.ts\n', status: 'added', additions: 0, deletions: 0 },
    ];

    const edits = listFileEdits(buildCall({ toolName: 'patch', metadata: { files } }), DIRECTORY);

    assert.deepEqual(edits, [
      { kind: 'changed', path: '/worktrees/project/src/count.ts', diff: HUNKS, lines: { added: 1, removed: 1 } },
      { kind: 'deleted', path: '/elsewhere/far.ts', diff: '@@ -1,1 +0,0 @@\n-1\n', lines: { added: 0, removed: 1 } },
      { kind: 'added', path: '/worktrees/project/empty.ts', diff: '', lines: { added: 0, removed: 0 } },
    ]);
  });

  itParam(
    'gives the whole file that the agent wrote: ${value.title}',
    [
      {
        title: 'a new one has its lines added',
        content: 'one\n\ntwo\n',
        output: 'Created file successfully: src/new.ts',
        expected: { kind: 'added', diff: '@@ -0,0 +1,3 @@\n+one\n+\n+two\n', lines: { added: 3, removed: 0 } },
      },
      {
        title: 'one over another one does not say what changed',
        content: 'one\ntwo',
        output: 'Wrote file successfully: src/new.ts',
        expected: { kind: 'overwritten', diff: '@@ -1,2 +1,2 @@\n one\n two\n', lines: { added: 0, removed: 0 } },
      },
      {
        title: 'an empty one has no line',
        content: '',
        output: 'Created file successfully: src/new.ts',
        expected: { kind: 'added', diff: '', lines: { added: 0, removed: 0 } },
      },
    ],
    ({ content, output, expected }) => {
      const edits = listFileEdits(buildCall({ toolName: 'write', input: { path: 'src/new.ts', content }, output }), DIRECTORY);

      assert.deepEqual(edits, [{ path: '/worktrees/project/src/new.ts', ...expected }]);
    },
  );

  itParam(
    'gives nothing for ${value.title}',
    [
      { title: 'a tool of a connector, whatever it says of files', call: { toolName: 'jira_search', metadata: { files: [FILE] } } },
      { title: 'a tool that says nothing of files', call: { metadata: undefined } },
      { title: 'files that are not in a list', call: { metadata: { files: 'count.ts' } } },
      { title: 'a file without its diff', call: { metadata: { files: [{ ...FILE, patch: undefined }, null, 'count.ts'] } } },
      { title: 'a file without its counts', call: { metadata: { files: [{ ...FILE, additions: '1' }] } } },
      { title: 'a file changed in a way of its own', call: { metadata: { files: [{ ...FILE, status: 'toString' }] } } },
      { title: 'a write without its content', call: { toolName: 'write', input: { path: 'src/new.ts' } } },
    ],
    ({ call }) => {
      const edits = listFileEdits(buildCall(call), DIRECTORY);

      assert.deepEqual(edits, []);
    },
  );
});

function buildCall(overrides: Partial<DoneCall>): DoneCall {
  return { toolName: 'edit', input: {}, metadata: {}, output: '', ...overrides };
}
