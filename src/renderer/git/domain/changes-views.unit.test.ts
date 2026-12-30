import { describe, expect, it } from 'vitest';
import { joinTexts, rawText, text } from '#shared/i18n/text.ts';
import { generateBranchChanges, generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateCommitOrigin, generateReviewComment } from '#test-support/generators/review-comment.ts';
import {
  type ChangesViewId,
  type FileGroup,
  countCommitLines,
  describeLineCount,
  describeMissingBase,
  describeNoDiff,
  findChangesView,
  findChosenCommit,
  findChosenFile,
  findDefaultView,
  listFileGroups,
  summarizeChanges,
} from './changes-views.ts';

const DRAFT = generateChangedFile({ path: 'draft.ts' });
const DONE = generateChangedFile({ path: 'done.ts' });
const COMMIT = generateBranchCommit({ shortHash: '3f2a1c9', files: [DONE] });
const EMPTY_COMMIT = generateBranchCommit();
const CLEAN = generateBranchChanges();
const FULL = generateBranchChanges({
  uncommitted: [DRAFT],
  committed: { files: [DONE], commits: [EMPTY_COMMIT, COMMIT], hasOlderCommits: false },
});
const WITHOUT_BASE = generateBranchChanges({ baseBranch: 'develop', uncommitted: [DRAFT], committed: null });

describe('the view that shows first', () => {
  it.each([
    { what: 'a branch without a commit', changes: generateBranchChanges({ uncommitted: [DRAFT] }), expected: 'uncommitted' },
    { what: 'a branch with commits', changes: FULL, expected: 'branch' },
    {
      what: 'a branch whose commits undo each other',
      changes: generateBranchChanges({ committed: { files: [], commits: [COMMIT], hasOlderCommits: false } }),
      expected: 'branch',
    },
    {
      what: 'a branch that has merge commits only',
      changes: generateBranchChanges({ committed: { files: [DONE], commits: [], hasOlderCommits: false } }),
      expected: 'branch',
    },
    { what: 'a branch whose base git does not find', changes: WITHOUT_BASE, expected: 'uncommitted' },
  ])('is $expected for $what', ({ changes, expected }) => {
    expect(findDefaultView(changes)).toBe(expected);
  });

  it('is the one kept on this computer, when this devaim knows it', () => {
    expect(['uncommitted', 'branch', 'commits', 'another', null].map(findChangesView)).toEqual([
      'uncommitted',
      'branch',
      'commits',
      null,
      null,
    ]);
  });
});

describe('listFileGroups', () => {
  const describeGroups = (groups: FileGroup[]) =>
    groups.map(({ title, scope, files }) => ({ title, scope, paths: files.map(({ path }) => path) }));
  const notCommitted = { title: text('projects.changes.notCommitted'), scope: { kind: 'uncommitted' }, paths: ['draft.ts'] };
  const committed = { title: text('projects.changes.committed'), scope: { kind: 'committed' }, paths: ['done.ts'] };

  it.each([
    { view: 'uncommitted', commit: COMMIT, expected: [notCommitted] },
    { view: 'branch', commit: COMMIT, expected: [notCommitted, committed] },
    {
      view: 'commits',
      commit: COMMIT,
      expected: [
        {
          title: text('projects.changes.filesOfCommit', { commit: '3f2a1c9' }),
          scope: { kind: 'commit', hash: COMMIT.hash },
          paths: ['done.ts'],
        },
      ],
    },
    { view: 'commits', commit: undefined, expected: [] },
  ] as const)('lists the files of the view $view', ({ view, commit, expected }) => {
    expect(describeGroups(listFileGroups(view, FULL, commit))).toEqual(expected);
  });

  it.each(['uncommitted', 'branch', 'commits'] as const)('shows no group without a file, in the view %s', (view) => {
    expect(listFileGroups(view, CLEAN, EMPTY_COMMIT)).toEqual([]);
  });

  it.each([
    // done.ts was committed since: the comment stays where it was written.
    { view: 'uncommitted', expected: [notCommitted, 'other'], paths: ['gone.ts', 'done.ts'] },
    { view: 'branch', expected: [notCommitted, committed, 'other'], paths: ['gone.ts'] },
  ] as const)('lists, in the view $view, a file that the user commented on and that is no longer there', ({ view, expected, paths }) => {
    const comments = ['gone.ts', 'draft.ts', 'gone.ts', 'done.ts'].map((path) => generateReviewComment({ path }));

    const groups = listFileGroups(view, FULL, COMMIT, comments);

    expect({ ids: groups.map(({ id }) => id), other: groups.at(-1) }).toEqual({
      ids: expected.map((group) => (typeof group === 'string' ? group : group.scope.kind)),
      other: {
        id: 'other',
        title: text('projects.changes.otherFiles'),
        scope: { kind: 'uncommitted' },
        files: paths.map((path) => ({ path, status: '', isUntracked: false })),
      },
    });
  });

  it('lists, among the files not committed yet, one that was commented on in the whole branch and that no commit changes now', () => {
    const comments = ['done.ts', 'gone.ts'].map((path) => generateReviewComment({ path, origin: { kind: 'committed' } }));

    expect(
      describeGroups(listFileGroups('uncommitted', FULL, undefined, comments))
        .slice(1)
        .map(({ paths }) => paths),
    ).toEqual([['gone.ts']]);
  });

  it('lists, in a commit, a file that it no longer changes while it has a comment there', () => {
    const comments = [
      generateReviewComment({ path: 'gone.ts', origin: generateCommitOrigin(COMMIT) }),
      generateReviewComment({ path: 'done.ts', origin: generateCommitOrigin(COMMIT) }),
      generateReviewComment({ path: 'elsewhere.ts', origin: generateCommitOrigin(EMPTY_COMMIT) }),
      generateReviewComment({ path: 'draft.ts' }),
    ];

    expect(describeGroups(listFileGroups('commits', FULL, COMMIT, comments)).slice(1)).toEqual([
      { title: text('projects.changes.otherFiles'), scope: { kind: 'commit', hash: COMMIT.hash }, paths: ['gone.ts'] },
    ]);
  });

  it('does not take a renamed file for one that nothing changes', () => {
    const renamed = generateBranchChanges({ uncommitted: [generateChangedFile({ path: 'new.ts', previousPath: 'old.ts' })] });

    expect(listFileGroups('uncommitted', renamed, undefined, [generateReviewComment({ path: 'old.ts' })]).map(({ id }) => id)).toEqual([
      'uncommitted',
    ]);
  });

  it('still lists the files not committed yet when git does not find the base branch', () => {
    expect(describeGroups(listFileGroups('branch', WITHOUT_BASE, undefined))).toEqual([notCommitted]);
  });
});

describe('findChosenFile', () => {
  const deleted = generateChangedFile({ path: 'one.ts', status: 'D' });
  const created = generateChangedFile({ path: 'one.ts', status: 'U', isUntracked: true });
  const inCommits = generateChangedFile({ path: 'one.ts' });
  const other = generateChangedFile({ path: 'two.ts' });
  const [uncommitted, committed] = [{ kind: 'uncommitted' }, { kind: 'committed' }] as const;
  const group = (scope: FileGroup['scope'], ...files: FileGroup['files']): FileGroup => ({ id: 'other', title: rawText(''), scope, files });
  const both = [group(uncommitted, other, deleted, created), group(committed, inCommits)];

  it.each([
    {
      what: 'the new file among two of the same path',
      groups: both,
      file: created,
      scope: uncommitted,
      expected: [created, 'uncommitted'],
    },
    {
      what: 'the deleted file among two of the same path',
      groups: both,
      file: deleted,
      scope: uncommitted,
      expected: [deleted, 'uncommitted'],
    },
    { what: 'the committed file', groups: both, file: inCommits, scope: committed, expected: [inCommits, 'committed'] },
    {
      what: 'a file that is staged since',
      groups: [group(uncommitted, other, inCommits)],
      file: created,
      scope: uncommitted,
      expected: [inCommits, 'uncommitted'],
    },
    {
      what: 'a file that is committed since',
      groups: [group(uncommitted, other), group(committed, inCommits)],
      file: created,
      scope: uncommitted,
      expected: [inCommits, 'committed'],
    },
    {
      what: 'the file in the commit shown now',
      groups: [group({ kind: 'commit', hash: 'b' }, inCommits)],
      file: inCommits,
      scope: { kind: 'commit', hash: 'a' } as const,
      expected: [inCommits, 'commit'],
    },
  ])('finds $what', ({ groups, file, scope, expected }) => {
    const found = findChosenFile(groups, { file: { ...file }, scope });

    expect([found?.file, found?.scope.kind]).toEqual(expected);
  });

  it('follows a file that the agent renames, and prefers the file that has its path', () => {
    const renamed = generateChangedFile({ path: 'new-name.ts', status: 'R', previousPath: 'one.ts' });
    const choice = { file: inCommits, scope: committed };

    expect([
      findChosenFile([group(committed, other, renamed)], choice)?.file,
      findChosenFile([group(committed, renamed), group(uncommitted, created)], choice)?.file,
    ]).toEqual([renamed, created]);
  });

  it('finds nothing once the file is not changed any more', () => {
    expect(findChosenFile([group(uncommitted, other)], { file: created, scope: uncommitted })).toBeUndefined();
  });
});

describe('findChosenCommit', () => {
  const first = generateBranchCommit({ authoredAt: '2026-01-05T10:00:00Z' });
  const sameSecond = generateBranchCommit({ authoredAt: '2026-01-05T10:00:00Z' });
  const later = generateBranchCommit({ authoredAt: '2026-01-05T11:00:00Z' });

  it('finds the commit by its hash, even among commits of the same second and the same subject', () => {
    const twin = generateBranchCommit({ authoredAt: first.authoredAt, subject: first.subject });

    expect(findChosenCommit([first, twin, later], { ...twin })).toBe(twin);
  });

  it('follows a commit that an amend or a rebase wrote again', () => {
    const amended = generateBranchCommit({ authoredAt: later.authoredAt, subject: 'another subject' });

    expect(findChosenCommit([first, amended], later)).toBe(amended);
  });

  it('tells the commits of one second apart by their subject once a rebase wrote them again, or finds none', () => {
    const rewrite = (commit: typeof first, subject = commit.subject) => generateBranchCommit({ authoredAt: commit.authoredAt, subject });
    const [firstAgain, sameSecondAgain] = [rewrite(first), rewrite(sameSecond)];

    expect({
      rebased: findChosenCommit([firstAgain, sameSecondAgain], sameSecond),
      reworded: findChosenCommit([firstAgain, rewrite(sameSecond, 'another subject')], sameSecond),
    }).toEqual({ rebased: sameSecondAgain, reworded: undefined });
  });

  it('finds a commit by its hash once its subject changed, even among those of the same second', () => {
    const reworded = generateBranchCommit({ authoredAt: first.authoredAt, subject: 'another subject' });

    expect(findChosenCommit([sameSecond, reworded], { ...first, hash: reworded.hash })).toBe(reworded);
  });

  it('finds nothing once the commit left the branch', () => {
    expect(findChosenCommit([first], later)).toBeUndefined();
  });
});

describe('what a view says without a diff', () => {
  const withoutCommit = generateBranchChanges({ uncommitted: [DRAFT] });

  it.each<{ view: ChangesViewId; what: string; changes: typeof CLEAN; commit?: typeof COMMIT; expected: ReturnType<typeof text> | null }>([
    { view: 'uncommitted', what: 'files', changes: FULL, expected: text('projects.changes.chooseFile') },
    { view: 'uncommitted', what: 'no file', changes: CLEAN, expected: text('projects.changes.clean') },
    { view: 'branch', what: 'files', changes: FULL, expected: text('projects.changes.chooseFile') },
    { view: 'branch', what: 'no file', changes: CLEAN, expected: text('projects.changes.nothingOnBranch') },
    { view: 'branch', what: 'no file and no base', changes: { ...WITHOUT_BASE, uncommitted: [] }, expected: null },
    { view: 'commits', what: 'commits', changes: FULL, expected: text('projects.changes.chooseCommit') },
    { view: 'commits', what: 'the files of a commit', changes: FULL, commit: COMMIT, expected: text('projects.changes.chooseFile') },
    { view: 'commits', what: 'an empty commit', changes: FULL, commit: EMPTY_COMMIT, expected: text('projects.changes.emptyCommit') },
    { view: 'commits', what: 'no commit', changes: withoutCommit, expected: text('projects.changes.noCommit') },
    { view: 'commits', what: 'no base', changes: WITHOUT_BASE, expected: null },
  ])('fits the view $view with $what', ({ view, changes, commit, expected }) => {
    expect(describeNoDiff(view, changes, commit)).toEqual(expected);
  });

  it('names the base branch that git does not find, in the views that need it', () => {
    const views: ChangesViewId[] = ['uncommitted', 'branch', 'commits'];
    const warning = text('errors.git.branchStartNotFound', { branch: 'develop' });

    expect({
      withoutBase: views.map((view) => describeMissingBase(view, WITHOUT_BASE)),
      withBase: views.map((view) => describeMissingBase(view, FULL)),
    }).toEqual({ withoutBase: [null, warning, warning], withBase: [null, null, null] });
  });
});

describe('the count of the lines', () => {
  it('adds up the files of a commit, without those that git does not count', () => {
    const files = [
      generateChangedFile({ lines: { added: 18, removed: 1 } }),
      generateChangedFile(),
      generateChangedFile({ lines: { added: 2, removed: 3 } }),
    ];

    expect(countCommitLines(generateBranchCommit({ files }))).toEqual({ added: 20, removed: 4 });
  });

  it.each([
    { title: 'a branch without a commit', committed: null, expected: { fileCount: 1, lines: { added: 2, removed: 0 } } },
    {
      title: 'a file that is committed, then changed again',
      committed: { files: [generateChangedFile({ path: 'a.ts', lines: { added: 5, removed: 3 } })], commits: [], hasOlderCommits: false },
      expected: { fileCount: 1, lines: { added: 7, removed: 3 } },
    },
  ])('sums up what a branch changes, committed or not: $title', ({ committed, expected }) => {
    const uncommitted = [generateChangedFile({ path: 'a.ts', lines: { added: 2, removed: 0 } })];

    expect(summarizeChanges(generateBranchChanges({ uncommitted, committed }))).toEqual(expected);
  });

  it.each([
    { added: 1, removed: 1, expected: [text('projects.changes.lineAdded'), text('projects.changes.lineRemoved')] },
    { added: 2, removed: 0, expected: [text('projects.changes.linesAdded', { count: 2 })] },
    { added: 0, removed: 3, expected: [text('projects.changes.linesRemoved', { count: 3 })] },
  ])('says $added added and $removed removed', ({ added, removed, expected }) => {
    expect(describeLineCount({ added, removed })).toEqual(joinTexts(expected, ', '));
  });
});
