import { describe, expect, it } from 'vitest';
import { generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateCommentedLine, generateCommitOrigin, generateReviewComment } from '#test-support/generators/review-comment.ts';
import { buildCommentsRequest, buildOpeningRequest } from './agent-requests.ts';

const COMMIT = generateBranchCommit({ shortHash: '3f2a1c9', subject: 'docs(103): the French page' });
const QUOTES = 'The lines quoted, with their numbers, are those from when I wrote each comment.';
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

  it('names the worktree when it is given one', () => {
    const [first] = buildCommentsRequest([generateReviewComment()], '/worktrees/side').split('\n');

    expect(first).toBe(`Address this review comment on the changes in the worktree /worktrees/side. ${QUOTES}`);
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
  it.each([
    { worktreePath: null, branch: 'your branch' },
    { worktreePath: '/worktrees/side', branch: 'the branch of the worktree /worktrees/side' },
  ])('asks for the pull request of $branch, with the approval of the user', ({ worktreePath, branch }) => {
    expect(buildOpeningRequest(worktreePath)).toBe(
      [
        `Open the pull request of ${branch} on GitHub. This is my approval to push the branch and to post the pull request, even if your brief says not to post.`,
        'First commit what belongs to it and is not committed yet. Follow the conventions of the repository for its title, its description and its base branch. If the last pull request of the branch is merged or closed, open a new one.',
      ].join('\n\n'),
    );
  });
});
