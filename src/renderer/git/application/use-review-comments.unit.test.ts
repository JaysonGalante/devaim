import { afterEach, describe, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateCommentedLine, generateCommitOrigin, generateReviewComment } from '#test-support/generators/review-comment.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { CommentPlace } from '../domain/review-comments.ts';
import { useReviewComments } from './use-review-comments.ts';

const OWN = '/worktrees/own';
const SIDE = '/worktrees/side';
const PLACE: CommentPlace = { path: 'one.ts', isUntracked: false, origin: { kind: 'uncommitted' } };
const LINE = generateCommentedLine();

afterEach(() => {
  localStorage.clear();
});

async function setUpComments(projectId = 'project-1') {
  const worktreePath = shallowRef(OWN);
  const review = await createScreenApp().mountComposable(() => useReviewComments(projectId, worktreePath));
  // Writes and adds a comment, as the user does.
  const add = (id: string, words: string) => {
    review.act({ kind: 'open', id, line: LINE }, PLACE);
    review.act({ kind: 'write', id, draft: words }, PLACE);
    review.act({ kind: 'save', id }, PLACE);
  };
  return { worktreePath, review, add, listIds: () => review.comments.value.map(({ id }) => id) };
}

describe('useReviewComments', () => {
  it('opens a new comment on the line, in the worktree that shows', async () => {
    const { review } = await setUpComments();

    review.act({ kind: 'open', id: 'one', line: LINE }, PLACE);

    expect(review.comments.value).toEqual([{ ...PLACE, worktreePath: OWN, id: 'one', line: LINE, text: '', draft: '', editedAt: PLACE }]);
  });

  it('gives the comments of the worktree that shows only', async () => {
    const { worktreePath, add, listIds } = await setUpComments();
    add('own', 'One');
    worktreePath.value = SIDE;
    add('side', 'Two');
    const inSide = listIds();

    worktreePath.value = OWN;

    expect({ inSide, inOwn: listIds() }).toEqual({ inSide: ['side'], inOwn: ['own'] });
  });

  it('keeps the comments of the project once devaim opens again, the one being written too, but not an empty one', async () => {
    const { review, add } = await setUpComments();
    add('added', 'One');
    review.act({ kind: 'open', id: 'started', line: LINE }, PLACE);
    review.act({ kind: 'write', id: 'started', draft: 'Tw' }, PLACE);
    review.act({ kind: 'open', id: 'empty', line: LINE }, PLACE);

    const [later, otherProject] = [await setUpComments(), await setUpComments('project-2')];

    expect({
      later: later.review.comments.value.map(({ id, text, draft }) => ({ id, text, draft })),
      other: otherProject.listIds(),
    }).toEqual({
      later: [
        { id: 'added', text: 'One', draft: null },
        { id: 'started', text: '', draft: 'Tw' },
      ],
      other: [],
    });
  });

  it('forgets the comments that the agent has, but not one changed or added since', async () => {
    const { review, add } = await setUpComments();
    for (const id of ['taken', 'changed', 'opened']) add(id, 'Words');
    const taken = review.comments.value;
    review.act({ kind: 'edit', id: 'opened' }, PLACE);
    review.act({ kind: 'edit', id: 'changed' }, PLACE);
    review.act({ kind: 'write', id: 'changed', draft: 'Other words' }, PLACE);
    review.act({ kind: 'save', id: 'changed' }, PLACE);
    add('new', 'Words');

    review.forget([...taken, generateReviewComment()]);

    const readKept = ({ comments }: typeof review) => comments.value.map(({ id, text, draft }) => [id, text, draft]);
    const expected = [
      ['changed', 'Other words', null],
      ['opened', '', 'Words'],
      ['new', 'Words', null],
    ];
    expect({ now: readKept(review), later: readKept((await setUpComments()).review) }).toEqual({ now: expected, later: expected });
  });

  it('follows the commits of the worktree that shows only', async () => {
    const before = generateBranchCommit();
    const after = generateBranchCommit({ subject: before.subject, authoredAt: before.authoredAt });
    const { worktreePath, review } = await setUpComments();
    const place = { ...PLACE, origin: generateCommitOrigin(before) };
    review.act({ kind: 'open', id: 'own', line: LINE }, place);
    worktreePath.value = SIDE;
    review.act({ kind: 'open', id: 'side', line: LINE }, place);

    review.follow([after]);

    const inSide = review.comments.value.map(({ origin }) => origin);
    worktreePath.value = OWN;
    expect({ inSide, inOwn: review.comments.value.map(({ origin }) => origin) }).toEqual({
      inSide: [generateCommitOrigin(after)],
      inOwn: [generateCommitOrigin(before)],
    });
  });

  it('writes the commit of a comment again on this computer once it changed, and not at each read', async () => {
    const before = generateBranchCommit();
    const after = generateBranchCommit({ subject: before.subject, authoredAt: before.authoredAt });
    const { review } = await setUpComments();
    review.act({ kind: 'open', id: 'one', line: LINE }, { ...PLACE, origin: generateCommitOrigin(before) });
    review.act({ kind: 'write', id: 'one', draft: 'Words' }, { ...PLACE, origin: generateCommitOrigin(before) });
    const { value: written } = review.comments;

    review.follow([before]);
    const isSame = review.comments.value === written;
    review.follow([after]);
    const { value: followed } = review.comments;
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    review.follow([after]);

    expect({
      isSame,
      isSameLater: review.comments.value === followed,
      writes: setItem.mock.calls.length,
      kept: (await setUpComments()).review.comments.value.map(({ origin, editedAt }) => [origin, editedAt?.origin]),
    }).toEqual({ isSame: true, isSameLater: true, writes: 0, kept: [[generateCommitOrigin(after), generateCommitOrigin(after)]] });
  });
});
