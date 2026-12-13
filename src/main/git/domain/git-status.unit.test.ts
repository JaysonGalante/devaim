import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseGitStatus } from './git-status.ts';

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
