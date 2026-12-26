import type { BranchChanges, BranchCommit, ChangedFile } from '#shared/contract';
import { type ChangesViewId, type FileChoice, type FileGroup, findChosenFile, listFileGroups, listViewComments } from './changes-views.ts';
import type { LineFinder } from './commented-line.ts';
import { type ReviewComment, findPlace, isWritten } from './review-comments.ts';

// A comment on a file, and whether the change that shows is the one it belongs to.
export interface FileComment {
  readonly comment: ReviewComment;
  readonly isAtHome: boolean;
}

// A comment in a diff, and the index of its line there. Null when the diff does not have that line.
export interface PlacedComment {
  readonly comment: ReviewComment;
  readonly lineIndex: number | null;
}

// The file of a view that each of its comments belongs to. There it counts, and shows even once its line is gone.
export type CommentHomes = ReadonlyMap<ReviewComment, FileChoice>;

export function findCommentHomes(
  comments: readonly ReviewComment[],
  view: ChangesViewId,
  changes: BranchChanges,
  commit: BranchCommit | undefined,
): CommentHomes {
  const groups = listFileGroups(view, changes, commit, comments);
  return new Map(
    listViewComments(view, changes, commit, comments).flatMap((comment) => {
      const home = findFile(comment, groups);
      return home ? [[comment, home] as const] : [];
    }),
  );
}

// The comments that the diff of a file can show: those that belong there, and those of the other changes of the file, as
// one line can be in several of them.
export function listFileComments(comments: readonly ReviewComment[], homes: CommentHomes, choice: FileChoice): FileComment[] {
  const { path, previousPath } = choice.file;
  return comments
    .filter((comment) => [comment.path, findPlace(comment).path].some((one) => one === path || one === previousPath))
    .map((comment) => ({ comment, isAtHome: isSameFile(homes.get(comment), choice) }));
}

// Puts the comments of a file under their lines. One whose line is gone still shows in the change it belongs to.
export function placeComments(comments: readonly FileComment[], findLine: LineFinder): PlacedComment[] {
  return comments.flatMap(({ comment, isAtHome }) => {
    const lineIndex = findLine(comment.line) ?? null;
    return lineIndex !== null || isAtHome ? [{ comment, lineIndex }] : [];
  });
}

// How many comments the user wrote in each file of the list. A file without one is not in it.
export function countFileComments(homes: CommentHomes, groups: readonly FileGroup[]): ReadonlyMap<ChangedFile, number> {
  const written = [...homes].filter(([comment]) => isWritten(comment)).map(([, home]) => home);
  const counts = groups.flatMap(({ files, scope }) =>
    files.map((file) => [file, written.filter((home) => isSameFile(home, { file, scope })).length] as const),
  );
  return new Map(counts.filter(([, count]) => count > 0));
}

// How many comments the user wrote in each commit, by its hash. A commit without one is not in it.
export function countCommitComments(comments: readonly ReviewComment[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const { origin } of comments.filter(isWritten).map(findPlace)) {
    if (origin.kind === 'commit') counts.set(origin.commit.hash, (counts.get(origin.commit.hash) ?? 0) + 1);
  }
  return counts;
}

function findFile(comment: ReviewComment, groups: readonly FileGroup[]): FileChoice | undefined {
  const { path, isUntracked, origin } = findPlace(comment);
  const file: ChangedFile = { path, status: '', isUntracked };
  return findChosenFile(groups, { file, scope: { kind: origin.kind === 'uncommitted' ? 'uncommitted' : 'committed' } });
}

// A path can be twice in a list: deleted from the index, and still on disk.
function isSameFile(one: FileChoice | undefined, other: FileChoice): boolean {
  return one?.file.path === other.file.path && one.file.isUntracked === other.file.isUntracked && one.scope.kind === other.scope.kind;
}
