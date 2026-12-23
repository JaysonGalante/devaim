import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import {
  describeFileCount,
  describeFileStatus,
  describeLinesLeft,
  findChosenFile,
  listBranchOptions,
  listFileRows,
  parseDiff,
} from './changes.ts';

const track = (branch: string, worktreePath: string) => ({ branch, worktreePath, repositoryId: 'default', isAgentActive: false });

describe('listBranchOptions', () => {
  it('lists the branch of the project, then those it tracks, once each', () => {
    const project = generateProject({
      branch: 'dev-1',
      worktreePath: '/worktrees/1',
      branches: [track('dev-1', '/worktrees/1'), track('dev-1-api', '/worktrees/api')],
    });

    expect(listBranchOptions(project)).toEqual([
      { value: '/worktrees/1', label: 'dev-1' },
      { value: '/worktrees/api', label: 'dev-1-api' },
    ]);
  });

  it('lists the branch of a project that tracks none', () => {
    const project = generateProject({ branch: 'dev-1', worktreePath: '/worktrees/1', branches: undefined });

    expect(listBranchOptions(project)).toEqual([{ value: '/worktrees/1', label: 'dev-1' }]);
  });

  it('tells branches of the same name apart by the folder of their worktree', () => {
    const project = generateProject({
      branch: 'dev-1',
      worktreePath: '/worktrees/shop',
      branches: [track('dev-1', '/worktrees/web/'), track('dev-1', 'C:\\worktrees\\api\\'), track('dev-2', '/worktrees/other')],
    });

    expect(listBranchOptions(project).map(({ label }) => label)).toEqual(['dev-1 (shop)', 'dev-1 (web)', 'dev-1 (api)', 'dev-2']);
  });
});

describe('the list of files', () => {
  it.each([
    { count: 0, expected: text('projects.changes.noChange') },
    { count: 1, expected: text('projects.changes.changedFile') },
    { count: 2, expected: text('projects.changes.changedFiles', { count: 2 }) },
  ])('says how many files changed: $count', ({ count, expected }) => {
    expect(describeFileCount(count)).toEqual(expected);
  });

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

describe('findChosenFile', () => {
  const deleted = generateChangedFile({ path: 'one.ts', status: 'D' });
  const created = generateChangedFile({ path: 'one.ts', status: 'U', isUntracked: true });
  const other = generateChangedFile({ path: 'two.ts' });

  it('finds the file chosen among two of the same path', () => {
    expect([findChosenFile([other, deleted, created], { ...created }), findChosenFile([other, created, deleted], { ...deleted })]).toEqual([
      created,
      deleted,
    ]);
  });

  it('follows a file whose change is another one since', () => {
    const added = generateChangedFile({ path: 'one.ts', status: 'A' });

    expect(findChosenFile([other, added], created)).toBe(added);
  });

  it('finds nothing once the file is not changed any more', () => {
    expect(findChosenFile([other], created)).toBeUndefined();
  });
});

describe('parseDiff', () => {
  const listKinds = (diff: string) => parseDiff(diff).lines.map(({ kind, text: line }) => `${kind} ${line}`);

  it('tells the lines of the header, of the hunks and of the text apart', () => {
    const diff = [
      'diff --git a/query.sql b/query.sql',
      'index 1a2b3c4..5d6e7f8 100644',
      '--- a/query.sql',
      '+++ b/query.sql',
      '@@ -1,3 +1,3 @@ select',
      ' select 1;',
      '-select 2;',
      '+select 3;',
      '\\ No newline at end of file',
      '',
    ].join('\n');

    expect(listKinds(diff)).toEqual([
      'meta diff --git a/query.sql b/query.sql',
      'meta index 1a2b3c4..5d6e7f8 100644',
      'meta --- a/query.sql',
      'meta +++ b/query.sql',
      'hunk @@ -1,3 +1,3 @@ select',
      'context  select 1;',
      'removed -select 2;',
      'added +select 3;',
      'context \\ No newline at end of file',
    ]);
  });

  it('takes a removed "-- comment" and an added "++ sum" for the text they are, and the header of the next file for a header', () => {
    const diff =
      'diff --git a/a b/a\n@@ -1 +1 @@\n--- comment\n+++ sum\ndiff --git a/b b/b\nold mode 100644\n--- a/b\n+++ b/b\n@@ -1 +1 @@\n--- comment';

    expect(listKinds(diff)).toEqual([
      'meta diff --git a/a b/a',
      'hunk @@ -1 +1 @@',
      'removed --- comment',
      'added +++ sum',
      'meta diff --git a/b b/b',
      'context old mode 100644',
      'meta --- a/b',
      'meta +++ b/b',
      'hunk @@ -1 +1 @@',
      'removed --- comment',
    ]);
  });

  it('takes each line of a new file, which has no header, for an added one', () => {
    expect(listKinds('+++ i;\n+index = 1;\n+')).toEqual(['added +++ i;', 'added +index = 1;', 'added +']);
  });

  it.each([
    { count: 3, shown: 3, left: 0 },
    { count: 4000, shown: 4000, left: 0 },
    { count: 4001, shown: 4000, left: 1 },
    { count: 4500, shown: 4000, left: 500 },
  ])('draws at most 4,000 lines, and counts the ones left of $count, not the end of the last one', ({ count, shown, left }) => {
    const diff = `${Array.from({ length: count }, (_, index) => `+line ${String(index + 1)}`).join('\n')}\n`;

    const parsed = parseDiff(diff);

    expect({ shown: parsed.lines.length, last: parsed.lines.at(-1)?.text, left: parsed.left }).toEqual({
      shown,
      last: `+line ${String(shown)}`,
      left,
    });
  });

  it.each([
    { count: 1, expected: text('projects.changes.moreLine') },
    { count: 2, expected: text('projects.changes.moreLines', { count: 2 }) },
  ])('says how many lines are left: $count', ({ count, expected }) => {
    expect(describeLinesLeft(count)).toEqual(expected);
  });
});
