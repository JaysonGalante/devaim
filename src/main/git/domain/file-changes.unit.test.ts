import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { parseFileChanges, readFileChanges } from './file-changes.ts';

const BLOBS = '71ac1b5 8300d45';

describe('parseFileChanges', () => {
  it('reads what changed in each file, with its lines added and removed', () => {
    const output = [
      `:100644 100644 ${BLOBS} M`,
      'src/app.ts',
      `:000000 100644 ${BLOBS} A`,
      'notes/new file.md',
      `:100644 000000 ${BLOBS} D`,
      'gone.ts',
      `:120000 100644 ${BLOBS} T`,
      'link',
      '12\t3\tsrc/app.ts',
      '0\t0\tnotes/new file.md',
      '0\t40\tgone.ts',
      '1\t1\tlink',
      '',
    ].join('\0');

    const files = parseFileChanges(output);

    assert.deepEqual(files, [
      { path: 'src/app.ts', status: 'M', isUntracked: false, lines: { added: 12, removed: 3 } },
      { path: 'notes/new file.md', status: 'A', isUntracked: false, lines: { added: 0, removed: 0 } },
      { path: 'gone.ts', status: 'D', isUntracked: false, lines: { added: 0, removed: 40 } },
      { path: 'link', status: 'T', isUntracked: false, lines: { added: 1, removed: 1 } },
    ]);
  });

  it('keeps the path before a rename, but not the file that a copy comes from, which is still there', () => {
    const output = [
      `:100644 100644 ${BLOBS} R066`,
      'one.ts',
      'two.ts',
      `:100644 100644 ${BLOBS} C100`,
      'kept.ts',
      'copy.ts',
      '2\t1\t',
      'one.ts',
      'two.ts',
      '5\t0\t',
      'kept.ts',
      'copy.ts',
      '',
    ].join('\0');

    const files = parseFileChanges(output);

    assert.deepEqual(files, [
      { path: 'two.ts', status: 'R', isUntracked: false, previousPath: 'one.ts', lines: { added: 2, removed: 1 } },
      { path: 'copy.ts', status: 'C', isUntracked: false, lines: { added: 5, removed: 0 } },
    ]);
  });

  it('gives no line to a file that git does not count, such as an image', () => {
    const files = parseFileChanges([`:100644 100644 ${BLOBS} M`, 'logo.png', '-\t-\tlogo.png', ''].join('\0'));

    assert.deepEqual(files, [{ path: 'logo.png', status: 'M', isUntracked: false }]);
  });

  itParam(
    'takes a path for a path, whatever it looks like: ${value}',
    ['commit', `:100644 100644 ${BLOBS} M`, '1\t2\tfake.ts', 'line\nbreak.ts', '-\t-\t'],
    (path) => {
      const files = parseFileChanges([`:100644 100644 ${BLOBS} M`, path, `3\t4\t${path}`, ''].join('\0'));

      assert.deepEqual(files, [{ path, status: 'M', isUntracked: false, lines: { added: 3, removed: 4 } }]);
    },
  );

  it('reads nothing where nothing changed', () => {
    assert.deepEqual(parseFileChanges(''), []);
  });
});

describe('readFileChanges', () => {
  it('starts at the token given, and tells where the files end', () => {
    const tokens = ['commit', '', `\n:100644 100644 ${BLOBS} M`, 'one.ts', '1\t0\tone.ts', '', 'commit', 'next'];

    const { files, end } = readFileChanges(tokens, 1);

    assert.deepEqual({ paths: files.map(({ path }) => path), end }, { paths: ['one.ts'], end: 6 });
  });
});
