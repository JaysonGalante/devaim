import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { describeFileStatus, listFileRows } from './changes.ts';

describe('the list of files', () => {
  it.each([
    { status: 'M', expected: text('projects.changes.modified') },
    { status: 'A', expected: text('projects.changes.added') },
    { status: 'D', expected: text('projects.changes.deleted') },
    { status: 'R', expected: text('projects.changes.renamed') },
    { status: 'C', expected: text('projects.changes.copied') },
    { status: 'U', expected: text('projects.changes.untracked') },
    { status: 'T', expected: 'T' },
  ])('says what $status means', ({ status, expected }) => {
    expect(describeFileStatus(generateChangedFile({ status }))).toEqual(expected);
  });

  it('gives a key of its own to each file, even to a path listed twice', () => {
    const files = [
      generateChangedFile({ path: 'one.ts', status: 'D' }),
      generateChangedFile({ path: 'two.ts' }),
      generateChangedFile({ path: 'one.ts', status: 'U', isUntracked: true }),
    ];

    const rows = listFileRows(files);

    expect({
      files: rows.map(({ file }) => file),
      firstKeys: rows.slice(0, 2).map(({ key }) => key),
      keys: new Set(rows.map(({ key }) => key)).size,
    }).toEqual({
      files,
      firstKeys: ['one.ts', 'two.ts'],
      keys: 3,
    });
  });
});
