import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { describeFileCount, describeFileStatus, findChosenFile, listBranchOptions, listFileRows } from './changes.ts';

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
