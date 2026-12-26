import { describe, expect, it } from 'vitest';
import type { DiffScope } from '#shared/contract';
import { renderEnglish } from '#shared/i18n/render-text.ts';
import { generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateCommentedLine, generateCommitOrigin, generateReviewComment } from '#test-support/generators/review-comment.ts';
import {
  type CommentChange,
  type CommentPlace,
  changeComments,
  describeCommentCount,
  describeCommentOutcome,
  describeCommentTitle,
  describeCommentedLine,
  describeOrigin,
  followCommits,
  isReady,
  isWritten,
  takeComments,
} from './review-comments.ts';

const ADDED = generateReviewComment({ id: 'one', text: 'Name it.' });
const PLACE: CommentPlace = { path: 'renamed.ts', isUntracked: true, origin: { kind: 'committed' } };
// The agent renamed the file while the user wrote.
const RENAMED = { path: PLACE.path, isUntracked: PLACE.isUntracked };
const EDITED = generateReviewComment({ id: 'one', text: 'Name it.', draft: ' Name each one. \n', editedAt: PLACE });
const NEW = generateReviewComment({ id: 'one', text: '', draft: 'Why?', editedAt: PLACE });
const OTHER = generateReviewComment({ id: 'two' });
const COMMIT = generateBranchCommit({ hash: '3f2a1c9', shortHash: '3f2a1c9' });

describe('changeComments', () => {
  it.each<{ what: string; comment: typeof ADDED; kind: Exclude<CommentChange['kind'], 'write'>; expected: Partial<typeof ADDED> | null }>([
    {
      what: 'opens the editor on the words of the comment',
      comment: ADDED,
      kind: 'edit',
      expected: { text: 'Name it.', draft: 'Name it.', editedAt: PLACE },
    },
    {
      what: 'keeps what the editor holds, without the space around it',
      comment: EDITED,
      kind: 'save',
      expected: { ...RENAMED, text: 'Name each one.', draft: null, editedAt: null },
    },
    { what: 'adds a new comment', comment: NEW, kind: 'save', expected: { ...RENAMED, text: 'Why?', draft: null, editedAt: null } },
    {
      what: 'does not keep an empty comment',
      comment: { ...EDITED, draft: ' \n' },
      kind: 'save',
      expected: { text: 'Name it.', draft: ' \n' },
    },
    {
      what: 'goes back to the words of the comment',
      comment: EDITED,
      kind: 'cancel',
      expected: { text: 'Name it.', draft: null, editedAt: null },
    },
    { what: 'drops a new comment', comment: NEW, kind: 'cancel', expected: null },
    { what: 'drops a comment', comment: ADDED, kind: 'delete', expected: null },
  ])('$what on $kind', ({ comment, kind, expected }) => {
    const changed = changeComments([comment, OTHER], { kind, id: 'one' }, PLACE);

    expect(changed).toEqual([...(expected ? [{ ...comment, ...expected }] : []), OTHER]);
  });

  it('holds what the user writes, and where', () => {
    const place = { ...PLACE, path: 'renamed-again.ts' };

    expect(changeComments([OTHER, NEW], { kind: 'write', id: 'one', draft: 'Why not?' }, place)).toEqual([
      OTHER,
      { ...NEW, draft: 'Why not?', editedAt: place },
    ]);
  });
});

describe('a comment on a commit', () => {
  const onCommit = generateReviewComment({ id: 'one', draft: 'Words', origin: generateCommitOrigin(COMMIT) });

  it.each([
    { what: 'written on a commit and saved in the whole branch', comment: onCommit, place: PLACE },
    {
      what: 'written in the whole branch and saved on a commit',
      comment: generateReviewComment({ id: 'one', draft: 'Words' }),
      place: { ...PLACE, origin: generateCommitOrigin(COMMIT) },
    },
  ])('keeps the name of its file, $what', ({ comment, place }) => {
    expect(changeComments([comment], { kind: 'save', id: 'one' }, place)).toEqual([{ ...comment, text: 'Words', draft: null }]);
  });

  it('keeps the subject to find the commit by, when another one stands for it in the middle of a rebase', () => {
    const [other, next] = [generateBranchCommit({ authoredAt: COMMIT.authoredAt }), generateBranchCommit()];
    const known = generateCommitOrigin({ ...COMMIT, hash: other.hash, shortHash: other.shortHash });
    const comment = { ...onCommit, origin: known };
    const writeOn = (commit: typeof other) =>
      changeComments([comment], { kind: 'write', id: 'one', draft: 'Word' }, { ...PLACE, origin: generateCommitOrigin(commit) })[0]
        ?.editedAt;

    expect([writeOn(other), writeOn(next)]).toEqual([
      { ...PLACE, origin: known },
      { ...PLACE, origin: generateCommitOrigin(next) },
    ]);
  });
});

describe('followCommits', () => {
  const REWRITTEN = generateBranchCommit({ shortHash: '7909fec', authoredAt: COMMIT.authoredAt, subject: 'docs: another subject' });
  const onCommit = generateReviewComment({ origin: generateCommitOrigin(COMMIT) });

  it('tells a comment that its commit was written again, but keeps the subject and the time to find it by', () => {
    const followed = followCommits([OTHER, onCommit], () => REWRITTEN);

    const { hash, shortHash } = REWRITTEN;
    expect(followed).toEqual([OTHER, { ...onCommit, origin: generateCommitOrigin({ ...COMMIT, hash, shortHash }) }]);
  });

  it('tells it where the user writes too, which can be another commit', () => {
    const other = generateBranchCommit();
    const { hash, shortHash } = REWRITTEN;
    const edited = { ...onCommit, origin: generateCommitOrigin(other), editedAt: { ...PLACE, origin: generateCommitOrigin(COMMIT) } };

    const [followed] = followCommits([edited], (commit) => (commit.hash === COMMIT.hash ? REWRITTEN : undefined));

    expect(followed).toEqual({ ...edited, editedAt: { ...PLACE, origin: generateCommitOrigin({ ...COMMIT, hash, shortHash }) } });
  });

  it.each([
    { what: 'the commit is the same', found: COMMIT },
    { what: 'the commit is gone', found: undefined },
  ])('gives the same comments when $what', ({ found }) => {
    const comments = [OTHER, onCommit];

    expect(followCommits(comments, () => found)).toBe(comments);
  });
});

describe('takeComments', () => {
  it.each([
    { what: 'drops a comment that the agent has', comment: ADDED, expected: [] },
    { what: 'drops it when the user opened it and changed nothing', comment: { ...ADDED }, expected: [] },
    {
      what: 'keeps one that the user changed meanwhile',
      comment: { ...ADDED, text: 'Name all.' },
      expected: [{ ...ADDED, text: 'Name all.' }],
    },
    { what: 'makes a new comment of one open in its editor', comment: EDITED, expected: [{ ...EDITED, text: '' }] },
  ])('$what', ({ comment, expected }) => {
    // Another comment can have the same words.
    const same = { ...ADDED, id: 'two' };

    expect(takeComments([comment, same], [ADDED])).toEqual([...expected, same]);
  });
});

describe('a comment', () => {
  it('goes to the agent once its editor is closed, and is written once it has words', () => {
    const describeState = (comment: typeof ADDED) => ({ isReady: isReady(comment), isWritten: isWritten(comment) });

    expect({
      added: describeState(ADDED),
      emptied: describeState({ ...ADDED, draft: '' }),
      started: describeState(NEW),
      opened: describeState({ ...NEW, draft: ' ' }),
    }).toEqual({
      added: { isReady: true, isWritten: true },
      emptied: { isReady: false, isWritten: true },
      started: { isReady: false, isWritten: true },
      opened: { isReady: false, isWritten: false },
    });
  });

  it.each([
    { what: 'an added line', line: { number: 15 }, origin: undefined, shown: 15, place: 'line 15', title: 'Your comment for the agent' },
    {
      what: 'a line that moved',
      line: { number: 15 },
      origin: undefined,
      shown: 20,
      place: 'line 20',
      title: 'Your comment for the agent',
    },
    {
      what: 'a line that is gone',
      line: { number: 15 },
      origin: undefined,
      shown: null,
      place: 'line 15',
      title: 'Your comment for the agent',
    },
    {
      what: 'a removed line',
      line: { kind: 'removed' as const, number: 14 },
      origin: undefined,
      shown: 14,
      place: 'removed line 14',
      title: 'Your comment for the agent',
    },
    {
      what: 'a line of a commit, which shows in the whole branch',
      line: { number: 3 },
      origin: generateCommitOrigin(COMMIT),
      shown: 20,
      place: 'line 3 of 3f2a1c9',
      title: 'Your comment for the agent · on 3f2a1c9',
    },
  ])('says where it is, on $what', ({ line, shown, origin = { kind: 'committed' as const }, place, title }) => {
    const comment = generateReviewComment({ line: generateCommentedLine(line), origin });

    expect({ place: renderEnglish(describeCommentedLine(comment, shown)), title: renderEnglish(describeCommentTitle(comment)) }).toEqual({
      place,
      title,
    });
  });
});

describe('describeOrigin', () => {
  it.each<{ scope: DiffScope; expected: unknown }>([
    { scope: { kind: 'uncommitted' }, expected: { kind: 'uncommitted' } },
    { scope: { kind: 'committed' }, expected: { kind: 'committed' } },
    { scope: { kind: 'commit', hash: COMMIT.hash }, expected: generateCommitOrigin(COMMIT) },
  ])('keeps which change a diff of $scope.kind shows', ({ scope, expected }) => {
    expect(describeOrigin(scope, COMMIT)).toEqual(expected);
  });

  it('refuses a commit that is not known', () => {
    expect(() => describeOrigin({ kind: 'commit', hash: 'abc' }, undefined)).toThrow('The commit abc of the diff is not known.');
  });
});

describe('what is said of the comments', () => {
  it('tells what the user did, when nothing else shows it', () => {
    const kinds = ['open', 'write', 'edit', 'cancel', 'save', 'delete'] as const;

    expect(kinds.map((kind) => describeCommentOutcome(kind)).map((said) => said && renderEnglish(said))).toEqual([
      ...[null, null, null, null],
      ...['Comment saved.', 'Comment deleted.'],
    ]);
  });

  it('counts them', () => {
    expect([1, 2].map((count) => renderEnglish(describeCommentCount(count)))).toEqual(['1 comment', '2 comments']);
  });
});
