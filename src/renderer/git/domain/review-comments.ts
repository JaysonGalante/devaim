import type { BranchCommit, DiffScope } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import type { CommentedLine } from './commented-line.ts';

// What tells a commit from another one, even once a rebase or an amend wrote it again (findChosenCommit()).
export type CommitIdentity = Pick<BranchCommit, 'hash' | 'shortHash' | 'subject' | 'authoredAt'>;

// The change that the user commented on: the one not committed yet, that of the whole branch, or that of one commit.
export type CommentOrigin = { readonly kind: 'uncommitted' | 'committed' } | { readonly kind: 'commit'; readonly commit: CommitIdentity };

// Where a comment is: a file, and which of its changes.
export interface CommentPlace {
  readonly path: string;
  readonly isUntracked: boolean;
  readonly origin: CommentOrigin;
}

// A comment of the user for the agent, on a line of a diff, with the place where it was written.
export interface ReviewComment extends CommentPlace {
  readonly id: string;
  // The key of its branch: its worktree, or the address of a pull request outside the project.
  readonly worktreePath: string;
  readonly line: CommentedLine;
  // Empty until the user adds the comment.
  readonly text: string;
  // What its editor holds. Null while it is closed.
  readonly draft: string | null;
  // Where the user last wrote in its editor. It can be another place than the first one: the agent commits or renames the file
  // meanwhile, and a comment shows in each view that has its line. Null while the editor is closed.
  readonly editedAt: CommentPlace | null;
}

export type CommentChange =
  | { readonly kind: 'write'; readonly id: string; readonly draft: string }
  | { readonly kind: 'edit' | 'cancel' | 'save' | 'delete'; readonly id: string };

// What the user does with the comments of a diff.
export type CommentAction = { readonly kind: 'open'; readonly id: string; readonly line: CommentedLine } | CommentChange;

export function describeOrigin(scope: DiffScope, commit: CommitIdentity | undefined): CommentOrigin {
  if (scope.kind !== 'commit') return { kind: scope.kind };
  if (!commit) throw new Error(`The commit ${scope.hash} of the diff is not known.`);
  const { hash, shortHash, subject, authoredAt } = commit;
  return { kind: 'commit', commit: { hash, shortHash, subject, authoredAt } };
}

// Where a comment belongs: where the user writes in it, so that nothing takes its editor away, or else where it was written.
export function findPlace(comment: ReviewComment): CommentPlace {
  return comment.editedAt ?? comment;
}

// Changes the comments as the user asks for. place is the file on screen.
export function changeComments(comments: readonly ReviewComment[], change: CommentChange, place: CommentPlace): ReviewComment[] {
  return comments.flatMap((comment) => (comment.id === change.id ? changeComment(comment, change, keepCommit(comment, place)) : [comment]));
}

// The file on screen, with its commit as the comment knows it: the first subject and time find it again after a rebase
// (followCommit()).
function keepCommit(comment: ReviewComment, place: CommentPlace): CommentPlace {
  const { origin } = findPlace(comment);
  return place.origin.kind === 'commit' && isOnCommit({ origin }, place.origin.commit) ? { ...place, origin } : place;
}

// The comment once changed, or none.
function changeComment(comment: ReviewComment, change: CommentChange, place: CommentPlace): ReviewComment[] {
  const closed: ReviewComment = { ...comment, draft: null, editedAt: null };
  switch (change.kind) {
    case 'write':
      return [{ ...comment, draft: change.draft, editedAt: place }];
    case 'edit':
      return [{ ...comment, draft: comment.text, editedAt: place }];
    case 'cancel':
      return isAdded(comment) ? [closed] : [];
    case 'save':
      return [comment.draft?.trim() ? { ...closed, ...findSavedFile(comment, place), text: comment.draft.trim() } : comment];
    case 'delete':
      return [];
    default:
      throw new UnreachableCaseError(change);
  }
}

// The file of a comment that the user saves: the one on screen, as the agent can rename it while they write. In a commit, a
// file keeps the name it has there.
function findSavedFile({ path, isUntracked, origin }: ReviewComment, place: CommentPlace): Pick<CommentPlace, 'path' | 'isUntracked'> {
  const isInCommit = origin.kind === 'commit' || place.origin.kind === 'commit';
  return isInCommit ? { path, isUntracked } : { path: place.path, isUntracked: place.isUntracked };
}

// The commit as it is now, for the next search. It keeps the subject and the time that it was chosen with: in the middle of a
// rebase, another commit of the same second can stand for it until it is back.
export function followCommit<Commit extends CommitIdentity>(chosen: CommitIdentity, found: Commit): Commit {
  return { ...found, subject: chosen.subject, authoredAt: chosen.authoredAt };
}

// Tells the comments that the commits they are on were written again, by an amend or a rebase. Those of a commit that is gone
// keep it. findCommit finds a commit as it is now.
export function followCommits(
  comments: readonly ReviewComment[],
  findCommit: (commit: CommitIdentity) => CommitIdentity | undefined,
): readonly ReviewComment[] {
  function follow<Place extends CommentPlace>(place: Place): Place {
    if (place.origin.kind !== 'commit') return place;
    const { commit } = place.origin;
    const found = findCommit(commit);
    if (!found || isOnCommit(place, found)) return place;
    return { ...place, origin: describeOrigin({ kind: 'commit', hash: found.hash }, followCommit(commit, found)) };
  }
  const followed = comments.map((comment) => {
    const editedAt = comment.editedAt && follow(comment.editedAt);
    return follow(editedAt === comment.editedAt ? comment : { ...comment, editedAt });
  });
  return followed.some((comment, index) => comment !== comments[index]) ? followed : comments;
}

export function isOnCommit({ origin }: Pick<CommentPlace, 'origin'>, { hash }: Pick<CommitIdentity, 'hash'>): boolean {
  return origin.kind === 'commit' && origin.commit.hash === hash;
}

// The comments left once the agent has taken some. One that the user changed meanwhile stays. One open in its editor becomes a
// new comment, as the agent has its words of before.
export function takeComments(comments: readonly ReviewComment[], taken: readonly ReviewComment[]): ReviewComment[] {
  return comments.flatMap((comment) => {
    const isTaken = taken.some(({ id, text: takenText }) => id === comment.id && takenText === comment.text);
    if (!isTaken) return [comment];
    return isReady(comment) ? [] : [{ ...comment, text: '' }];
  });
}

export function isAdded({ text: addedText }: ReviewComment): boolean {
  return addedText !== '';
}

// Whether the comment goes to the agent as it is: the user does not write in it any more.
export function isReady({ draft }: ReviewComment): boolean {
  return draft === null;
}

// Whether the user wrote something in the comment, added or not.
export function isWritten(comment: ReviewComment): boolean {
  return isAdded(comment) || Boolean(comment.draft?.trim());
}

// The line of a comment in words, such as "line 3 of 3f2a1c9". number is the one it has in the diff that shows, as the agent
// can move it. In a commit, the line keeps the number it has there.
export function describeCommentedLine({ line: { kind, number: ownNumber }, origin }: ReviewComment, number: number | null): Text {
  const shownNumber = origin.kind === 'commit' ? ownNumber : (number ?? ownNumber);
  const line = text(kind === 'removed' ? 'projects.changes.onRemovedLine' : 'projects.changes.onLine', { line: shownNumber });
  return origin.kind === 'commit' ? text('projects.changes.onLineOfCommit', { line, commit: origin.commit.shortHash }) : line;
}

// The title of a comment, with its commit when it was written in one.
export function describeCommentTitle({ origin }: ReviewComment): Text {
  const title = text('projects.changes.yourComment');
  if (origin.kind !== 'commit') return title;
  return joinTexts([title, text('projects.changes.onCommit', { commit: origin.commit.shortHash })], ' · ');
}

// What to say of a comment once the user did something with it. Null when what shows says it.
export function describeCommentOutcome(kind: CommentAction['kind']): Text | null {
  switch (kind) {
    case 'save':
      return text('projects.changes.commentSaved');
    case 'delete':
      return text('projects.changes.commentDeleted');
    case 'open':
    case 'write':
    case 'edit':
    case 'cancel':
      return null;
    default:
      throw new UnreachableCaseError(kind);
  }
}

export function describeCommentCount(count: number): Text {
  return count === 1 ? text('projects.changes.comment') : text('projects.changes.comments', { count });
}
