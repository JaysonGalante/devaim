import { describe, expect, it } from 'vitest';
import { generateBranchChanges, generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateCommentedLine, generateCommitOrigin, generateReviewComment } from '#test-support/generators/review-comment.ts';
import { type FileChoice, listFileGroups } from './changes-views.ts';
import {
  type CommentHomes,
  countCommitComments,
  countFileComments,
  findCommentHomes,
  listFileComments,
  placeComments,
} from './commented-files.ts';

// one.ts is changed by the two commits, and has changes not committed yet. two.ts was renamed by the second one.
const DRAFT = generateChangedFile({ path: 'one.ts' });
const DONE = generateChangedFile({ path: 'one.ts' });
const RENAMED = generateChangedFile({ path: 'two.ts', status: 'R', previousPath: 'before.ts' });
const FIRST = generateBranchCommit({ authoredAt: '2026-01-05T10:00:00Z', files: [DONE] });
const SECOND = generateBranchCommit({ authoredAt: '2026-01-05T11:00:00Z', files: [DONE, RENAMED] });
const committed = { files: [DONE, RENAMED], commits: [FIRST, SECOND], hasOlderCommits: false };
const CHANGES = generateBranchChanges({ uncommitted: [DRAFT], committed });
const COMMITTED = { kind: 'committed' } as const;
const GONE_COMMIT = generateCommitOrigin(generateBranchCommit({ authoredAt: '2026-01-04T10:00:00Z' }));

const describeHome = (home: FileChoice | undefined) => home && `${home.scope.kind} ${home.file.path}`;

describe('findCommentHomes', () => {
  it.each([
    { what: 'on a change not committed yet', comment: {}, homes: ['uncommitted one.ts', 'uncommitted one.ts', undefined] },
    { what: 'on the whole branch', comment: { origin: COMMITTED }, homes: [undefined, 'committed one.ts', undefined] },
    {
      what: 'on the commit chosen',
      comment: { origin: generateCommitOrigin(SECOND) },
      homes: [undefined, 'committed one.ts', 'commit one.ts'],
    },
    {
      what: 'on another commit',
      comment: { origin: generateCommitOrigin(FIRST) },
      homes: [undefined, 'committed one.ts', undefined],
    },
    { what: 'on a commit that is gone', comment: { origin: GONE_COMMIT }, homes: [undefined, 'committed one.ts', undefined] },
    { what: 'on a file committed since', comment: { path: 'two.ts' }, homes: ['uncommitted two.ts', 'committed two.ts', undefined] },
    { what: 'on a file renamed since', comment: { path: 'before.ts' }, homes: ['uncommitted before.ts', 'committed two.ts', undefined] },
    {
      what: 'on a file of the branch renamed since',
      comment: { path: 'before.ts', origin: COMMITTED },
      homes: [undefined, 'committed two.ts', undefined],
    },
    {
      what: 'that the user edits in another place',
      comment: { origin: COMMITTED, editedAt: { path: 'two.ts', isUntracked: false, origin: generateCommitOrigin(SECOND) } },
      homes: [undefined, 'committed two.ts', 'commit two.ts'],
    },
    {
      what: 'on a file that nothing changes any more',
      comment: { path: 'gone.ts' },
      homes: ['uncommitted gone.ts', 'uncommitted gone.ts', undefined],
    },
  ])('finds the file of a comment $what, in each view', ({ comment: overrides, homes }) => {
    const comment = generateReviewComment(overrides);

    const found = (['uncommitted', 'branch', 'commits'] as const).map((view) =>
      describeHome(findCommentHomes([comment], view, CHANGES, SECOND).get(comment)),
    );

    expect(found).toEqual(homes);
  });

  it('keeps a comment on a commit that no longer changes its file', () => {
    const comment = generateReviewComment({ origin: generateCommitOrigin(SECOND), path: 'gone.ts' });

    expect(findCommentHomes([comment], 'commits', CHANGES, SECOND).get(comment)).toEqual({
      file: { path: 'gone.ts', status: '', isUntracked: false },
      scope: { kind: 'commit', hash: SECOND.hash },
    });
  });

  it('gives no comment to a commit while none is chosen', () => {
    expect(findCommentHomes([generateReviewComment({ origin: GONE_COMMIT })], 'commits', CHANGES, undefined).size).toBe(0);
  });
});

describe('listFileComments', () => {
  it('gives each comment on the file, and tells those that belong to the change that shows', () => {
    const [onDraft, onBranch, onOther] = [
      generateReviewComment(),
      generateReviewComment({ origin: COMMITTED }),
      generateReviewComment({ path: 'two.ts' }),
    ];
    const comments = [onDraft, onBranch, onOther];
    const homes = findCommentHomes(comments, 'branch', CHANGES, undefined);

    expect(listFileComments(comments, homes, { file: DONE, scope: COMMITTED })).toEqual([
      { comment: onDraft, isAtHome: false },
      { comment: onBranch, isAtHome: true },
    ]);
  });

  it('gives a comment that the user edits elsewhere, as its line can be here too', () => {
    const comment = generateReviewComment({ draft: 'Words', editedAt: { path: 'two.ts', isUntracked: false, origin: COMMITTED } });
    const homes = findCommentHomes([comment], 'branch', CHANGES, undefined);

    expect(listFileComments([comment], homes, { file: DONE, scope: COMMITTED })).toEqual([{ comment, isAtHome: false }]);
  });

  it('gives a comment that the user edits there, whatever file it was written on', () => {
    const editedAt = { path: 'two.ts', isUntracked: false, origin: COMMITTED };
    const comment = generateReviewComment({ path: 'gone.ts', draft: 'Words', editedAt });
    const homes = findCommentHomes([comment], 'branch', CHANGES, undefined);

    expect(listFileComments([comment], homes, { file: RENAMED, scope: COMMITTED })).toEqual([{ comment, isAtHome: true }]);
  });

  it('gives the comments on the name that the file had', () => {
    const comment = generateReviewComment({ path: 'before.ts' });
    const homes = findCommentHomes([comment], 'branch', CHANGES, undefined);

    expect(listFileComments([comment], homes, { file: RENAMED, scope: COMMITTED })).toEqual([{ comment, isAtHome: true }]);
  });
});

describe('placeComments', () => {
  it('puts a comment under its line, or without a line where it belongs, and nowhere else', () => {
    const [found, gone, elsewhere] = [generateReviewComment(), generateReviewComment(), generateReviewComment()];
    const foundElsewhere = generateReviewComment({ line: generateCommentedLine({ number: 0 }) });
    const findLine = (line: typeof found.line) =>
      new Map([
        [found.line, 4],
        [foundElsewhere.line, 0],
      ]).get(line);

    const placed = placeComments(
      [
        { comment: found, isAtHome: true },
        { comment: gone, isAtHome: true },
        { comment: elsewhere, isAtHome: false },
        { comment: foundElsewhere, isAtHome: false },
      ],
      findLine,
    );

    expect(placed).toEqual([
      { comment: found, lineIndex: 4 },
      { comment: gone, lineIndex: null },
      { comment: foundElsewhere, lineIndex: 0 },
    ]);
  });
});

describe('the counts of comments', () => {
  const comments = [
    generateReviewComment(),
    generateReviewComment({ text: '', draft: 'Why?' }),
    generateReviewComment({ text: '', draft: ' ' }),
    generateReviewComment({ text: '', draft: ' ', origin: generateCommitOrigin(FIRST) }),
    generateReviewComment({ origin: generateCommitOrigin(FIRST) }),
    generateReviewComment({ origin: generateCommitOrigin(SECOND), path: 'two.ts' }),
    generateReviewComment({ origin: generateCommitOrigin(SECOND) }),
    generateReviewComment({ path: 'gone.ts' }),
  ];
  const describeCounts = (homes: CommentHomes, groups: ReturnType<typeof listFileGroups>) => {
    const counts = countFileComments(homes, groups);
    return groups.map(({ id, files }) => `${id}: ${files.map((file) => `${file.path} ${String(counts.get(file) ?? 'none')}`).join(', ')}`);
  };

  it('have every comment with words in the whole branch, each in one file', () => {
    const groups = listFileGroups('branch', CHANGES, undefined, comments);

    expect(describeCounts(findCommentHomes(comments, 'branch', CHANGES, undefined), groups)).toEqual([
      'uncommitted: one.ts 2',
      'committed: one.ts 2, two.ts 1',
      'other: gone.ts 1',
    ]);
  });

  it('have those of the commit chosen', () => {
    const groups = listFileGroups('commits', CHANGES, FIRST);

    expect(describeCounts(findCommentHomes(comments, 'commits', CHANGES, FIRST), groups)).toEqual(['commit: one.ts 1']);
  });

  it('have a comment once when its path is listed twice, deleted and new', () => {
    const files = [
      generateChangedFile({ path: 'one.ts', status: 'D' }),
      generateChangedFile({ path: 'one.ts', status: 'U', isUntracked: true }),
    ];
    const changes = generateBranchChanges({ uncommitted: files });
    const countOn = (isUntracked: boolean) => {
      const comment = generateReviewComment({ isUntracked });
      return describeCounts(
        findCommentHomes([comment], 'branch', changes, undefined),
        listFileGroups('branch', changes, undefined, [comment]),
      );
    };

    expect([countOn(false), countOn(true)]).toEqual([['uncommitted: one.ts 1, one.ts none'], ['uncommitted: one.ts none, one.ts 1']]);
  });

  it('have a comment in the commit where the user edits it', () => {
    const editedAt = { path: 'one.ts', isUntracked: false, origin: generateCommitOrigin(SECOND) };
    const comment = generateReviewComment({ origin: generateCommitOrigin(FIRST), draft: 'Words', editedAt });

    expect([...countCommitComments([comment])]).toEqual([[SECOND.hash, 1]]);
  });

  it('are known for each commit', () => {
    expect([...countCommitComments(comments)]).toEqual([
      [FIRST.hash, 1],
      [SECOND.hash, 2],
    ]);
  });
});
