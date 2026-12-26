import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildNewFileDiff, parseGitStatus } from './git-status.ts';

describe('parseGitStatus', () => {
  it('reads modified, untracked, renamed and deleted files', () => {
    const output = [' M src/app.ts', '?? notes/new file.md', 'R  src/new-name.ts', 'src/old-name.ts', 'D  src/gone.ts', ''].join('\0');

    const changes = parseGitStatus(output);

    assert.deepEqual(changes, [
      { path: 'src/app.ts', status: 'M', isUntracked: false },
      { path: 'notes/new file.md', status: 'U', isUntracked: true },
      { path: 'src/new-name.ts', status: 'R', isUntracked: false },
      { path: 'src/gone.ts', status: 'D', isUntracked: false },
    ]);
  });
});

describe('buildNewFileDiff', () => {
  const NO_NEWLINE = '\\ No newline at end of file\n';

  itParam(
    'shows the lines of a new file and no other: ${value.name}',
    [
      { name: 'one line', content: 'one\n', expected: '@@ -0,0 +1 @@\n+one\n' },
      { name: 'several lines, an empty one among them', content: 'one\n\ntwo\n', expected: '@@ -0,0 +1,3 @@\n+one\n+\n+two\n' },
      { name: 'an empty last line', content: 'one\n\n', expected: '@@ -0,0 +1,2 @@\n+one\n+\n' },
      { name: 'no end to its last line', content: 'one\ntwo', expected: `@@ -0,0 +1,2 @@\n+one\n+two\n${NO_NEWLINE}` },
      { name: 'nothing', content: '', expected: '' },
    ],
    ({ content, expected }) => {
      const diff = buildNewFileDiff(content);

      assert.equal(diff, expected);
    },
  );
});
