import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseCommitList } from './commit-list.ts';

describe('parseCommitList', () => {
  it('reads each commit with its files, even without a subject, or with one that looks like the start of a commit', () => {
    const output = [
      ...['commit', 'aaaa1111', 'aaaa', "Tess O'Neil", '2026-12-26T10:56:07+01:00', '2026-12-26T11:30:00+01:00', 'commit', ''],
      ...['\n:100644 100644 1 2 M', 'one.ts', '1\t0\tone.ts', ''],
      ...['commit', 'bbbb2222', 'bbbb', 'Agent', '2026-12-26T10:50:00Z', '2026-12-26T10:50:00Z', '', ''],
      ...['\n:000000 100644 0 1 A', 'commit', ':000000 100644 0 2 A', 'two.ts', '8\t0\tcommit', '3\t0\ttwo.ts', ''],
      ...['commit', 'cccc3333', 'cccc', 'Agent', '2026-12-26T10:40:00Z', '2026-12-26T10:40:00Z', 'chore: nothing', ''],
    ].join('\0');

    const commits = parseCommitList(output);

    assert.deepEqual(commits, [
      {
        hash: 'aaaa1111',
        shortHash: 'aaaa',
        subject: 'commit',
        author: "Tess O'Neil",
        authoredAt: '2026-12-26T10:56:07+01:00',
        committedAt: '2026-12-26T11:30:00+01:00',
        files: [{ path: 'one.ts', status: 'M', isUntracked: false, lines: { added: 1, removed: 0 } }],
      },
      {
        hash: 'bbbb2222',
        shortHash: 'bbbb',
        subject: '',
        author: 'Agent',
        authoredAt: '2026-12-26T10:50:00Z',
        committedAt: '2026-12-26T10:50:00Z',
        files: [
          { path: 'commit', status: 'A', isUntracked: false, lines: { added: 8, removed: 0 } },
          { path: 'two.ts', status: 'A', isUntracked: false, lines: { added: 3, removed: 0 } },
        ],
      },
      {
        hash: 'cccc3333',
        shortHash: 'cccc',
        subject: 'chore: nothing',
        author: 'Agent',
        authoredAt: '2026-12-26T10:40:00Z',
        committedAt: '2026-12-26T10:40:00Z',
        files: [],
      },
    ]);
  });

  it('reads no commit where there is none', () => {
    assert.deepEqual(parseCommitList(''), []);
  });
});
