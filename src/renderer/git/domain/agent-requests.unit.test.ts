import { describe, expect, it } from 'vitest';
import { generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateCommentedLine, generateCommitOrigin, generateReviewComment } from '#test-support/generators/review-comment.ts';
import { type RequestedBranch, buildAnotherRequest, buildCommentsRequest, buildOpeningRequest } from './agent-requests.ts';

const COMMIT = generateBranchCommit({ shortHash: '3f2a1c9', subject: 'docs(103): the French page' });
const QUOTES = 'The lines quoted, with their numbers, are those from when I wrote each comment.';
const SIDE: RequestedBranch = { name: 'dev-1-side', worktreePath: '/worktrees/side', number: null };
const SCREEN: RequestedBranch = { name: 'dev-1-screen', worktreePath: '/worktrees/screen', number: 204 };
const OUTSIDE: RequestedBranch = { name: 'dev-1-mobile', worktreePath: null, number: 209 };
const END = 'Once you are done, commit your changes. Push them only if the branch has an open pull request.';

describe('buildCommentsRequest', () => {
  it('gives each comment with its file, its line between those around it, and its commit', () => {
    const comments = [
      generateReviewComment({
        path: 'src/archive.ts',
        line: generateCommentedLine({ text: '  check(cards);', number: 15, before: ['{', 'function archive()'], after: ['}'] }),
        text: 'Name them.',
      }),
      generateReviewComment({
        path: 'docs/fr.md',
        line: generateCommentedLine({ text: 'Cochez les cartes.', number: 3 }),
        origin: generateCommitOrigin(COMMIT),
        text: 'Say how many.\n\n2. And why?',
      }),
      generateReviewComment({
        path: 'src/card.ts',
        line: generateCommentedLine({ kind: 'removed', text: '', number: 14 }),
        origin: { kind: 'committed' },
        text: 'Keep it.',
      }),
    ];

    expect(buildCommentsRequest(comments, null)).toBe(
      [
        `Address these 3 review comments on your changes. ${QUOTES}`,
        '1. src/archive.ts, line 15\n\n   > 13: function archive()\n   > 14: {\n   > 15:   check(cards);\n   > 16: }\n\n   Name them.',
        '2. docs/fr.md, line 3, in the commit 3f2a1c9 (docs(103): the French page)\n\n   > 3: Cochez les cartes.\n\n   Say how many.\n\n   2. And why?',
        '3. src/card.ts, removed line 14\n\n   > 14: \n\n   Keep it.',
        END,
      ].join('\n\n'),
    );
  });

  it.each([
    { branch: SIDE, where: '`dev-1-side`, in the worktree /worktrees/side' },
    { branch: SCREEN, where: '`dev-1-screen` (pull request #204), in the worktree /worktrees/screen' },
    { branch: OUTSIDE, where: '`dev-1-mobile` (pull request #209), which has no worktree on this computer: create one for it' },
  ])('names the branch when it is given one: $where', ({ branch, where }) => {
    const [first] = buildCommentsRequest([generateReviewComment()], branch).split('\n');

    expect(first).toBe(`Address this review comment on the changes of ${where}. ${QUOTES}`);
  });

  it('asks to update the branches stacked on it, each from the one below, without writing commits again', () => {
    const request = buildCommentsRequest([generateReviewComment()], SIDE, [
      { branch: SCREEN, base: 'dev-1-side' },
      { branch: OUTSIDE, base: 'dev-1-screen' },
    ]);

    expect(request.slice(request.indexOf(END))).toBe(
      [
        END,
        'Then update the branches stacked on it, in this order, so that each one has your new commits:',
        [
          '1. Merge `dev-1-side` into `dev-1-screen` (pull request #204), in the worktree /worktrees/screen.',
          '2. Merge `dev-1-screen` into `dev-1-mobile` (pull request #209), which has no worktree on this computer: create one for it.',
        ].join('\n'),
        'Update them with merge commits only: never rebase, amend or force-push them. Solve the conflicts, and check that each branch still works. Push each one that has an open pull request.',
      ].join('\n\n'),
    );
  });

  it('quotes the start of a very long line only', () => {
    const line = generateCommentedLine({ text: 'x'.repeat(5000), number: 1, after: ['y'.repeat(5000)] });

    expect(buildCommentsRequest([generateReviewComment({ line })], null)).toContain(
      `> 1: ${'x'.repeat(200)}…\n   > 2: ${'y'.repeat(200)}…\n`,
    );
  });

  it('keeps each comment in its item, past the ninth one too', () => {
    const comments = Array.from({ length: 11 }, () => generateReviewComment({ text: '```ts\nopen();' }));

    const items = buildCommentsRequest(comments, null)
      .split(/\n(?=\d+\. )/)
      .slice(1);

    const readIndent = (item: string) =>
      Math.min(
        ...item
          .split('\n')
          .slice(1)
          .filter(Boolean)
          .filter((line) => line !== END)
          .map((line) => line.search(/\S/)),
      );
    expect(items.map(readIndent)).toEqual([...Array.from({ length: 9 }, () => 3), 4, 4]);
  });
});

describe('buildOpeningRequest', () => {
  const APPROVAL = 'This is my approval to push the branch and to post the pull request, even if your brief says not to post.';

  it.each([
    { branch: null, subject: 'your branch on GitHub' },
    { branch: SIDE, subject: '`dev-1-side` on GitHub, from the worktree /worktrees/side' },
  ])('asks for the pull request of $subject, with the approval of the user', ({ branch, subject }) => {
    expect(buildOpeningRequest(branch)).toBe(
      [
        `Open the pull request of ${subject}. ${APPROVAL}`,
        'First commit what belongs to it and is not committed yet. Follow the conventions of the repository for its title, its description and its base branch. If the last pull request of the branch is merged or closed, open a new one.',
      ].join('\n\n'),
    );
  });

  it('gives the base branch of a branch stacked on another one', () => {
    expect(buildOpeningRequest(SIDE, SCREEN)).toBe(
      [
        `Open the pull request of \`dev-1-side\` on GitHub, from the worktree /worktrees/side. ${APPROVAL}`,
        'First commit what belongs to it and is not committed yet. Its base branch is `dev-1-screen` (pull request #204), as it is stacked on it. Follow the conventions of the repository for its title and its description. If the last pull request of the branch is merged or closed, open a new one.',
      ].join('\n\n'),
    );
  });
});

describe('buildAnotherRequest', () => {
  it('asks for the next pull request of the stack, with the approval of the user', () => {
    expect(buildAnotherRequest(SCREEN)).toBe(
      [
        'Open another pull request of this project on GitHub, on top of `dev-1-screen` (pull request #204). This is my approval to push its branch and to post it, even if your brief says not to post.',
        'Do the next part of the work in a new branch that starts from `dev-1-screen`, in a worktree of its own. Its base branch is `dev-1-screen`. Follow the conventions of the repository for its name, its commits, its title and its description. If nothing is left to do, or if you do not know what comes next, ask me before you start.',
      ].join('\n\n'),
    );
  });
});
