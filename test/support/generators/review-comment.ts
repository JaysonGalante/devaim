import type { CommentedLine } from '#renderer/git/domain/commented-line.ts';
import type { CommentOrigin, ReviewComment } from '#renderer/git/domain/review-comments.ts';
import type { BranchCommit } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateCommentedLine(overrides: Partial<CommentedLine> = {}): CommentedLine {
  return {
    kind: 'added',
    text: `const line = ${generateNumber()};`,
    number: 15,
    before: [],
    after: [],
    alike: { index: 0, count: 1 },
    ...overrides,
  };
}

// A comment that the user added, on a change not committed yet.
export function generateReviewComment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: `comment-${generateNumber()}`,
    worktreePath: '/worktrees/own',
    path: 'one.ts',
    isUntracked: false,
    origin: { kind: 'uncommitted' },
    line: generateCommentedLine(),
    text: 'Name each missing card.',
    draft: null,
    editedAt: null,
    ...overrides,
  };
}

export function generateCommitOrigin({ hash, shortHash, subject, authoredAt }: BranchCommit): CommentOrigin {
  return { kind: 'commit', commit: { hash, shortHash, subject, authoredAt } };
}
