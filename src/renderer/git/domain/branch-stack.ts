import { type Text, joinTexts, rawText, text } from '#shared/i18n/text.ts';
import { type BranchEntry, isOver, nameEntry } from './project-branches.ts';
import type { ReviewComment } from './review-comments.ts';

// A branch to update, and the one to merge into it.
export interface StackedBranch {
  readonly entry: BranchEntry;
  readonly base: string;
}

// What goes to the agent, as it was when the user asked for it: nothing in it changes while they confirm it.
export interface CommentRequest {
  // The branch of the comments, and those stacked on it, which the agent updates too.
  readonly branch: BranchEntry;
  readonly stacked: readonly StackedBranch[];
  readonly comments: readonly ReviewComment[];
  readonly message: string;
}

// The branches stacked on this one, at any height, in the order that the agent has to update them. The branches are in the order
// of listBranchEntries().
export function listBranchesAbove(entry: BranchEntry, entries: readonly BranchEntry[]): StackedBranch[] {
  if (isOver(entry)) return [];
  // The name of the branch to merge into those stacked on each one, by its id.
  const bases = new Map([[entry.id, entry.name]]);
  return entries.flatMap((candidate) => {
    const base = candidate.below === null ? undefined : bases.get(candidate.below);
    if (base === undefined || candidate.id === entry.id) return [];
    // One that is merged, or that is nowhere to be updated, leaves its place to the one under it.
    const isUpdated = !isOver(candidate) && (!candidate.isGone || candidate.pullRequest !== null);
    bases.set(candidate.id, isUpdated ? candidate.name : base);
    return isUpdated ? [{ entry: candidate, base }] : [];
  });
}

// The branch that a new pull request goes on top of: the last one of the project in the stack that this one is in, or else in the
// last stack. Null when the project has no open pull request.
export function findTopOfStack(entry: BranchEntry, entries: readonly BranchEntry[]): BranchEntry | null {
  const isOwn = ({ worktreePath, pullRequest }: BranchEntry) => worktreePath !== null && pullRequest?.state === 'open';
  return listOpenStack(entry, entries).findLast(isOwn) ?? entries.findLast(isOwn) ?? null;
}

// The open pull requests of the stack that this one is in, from the first one on.
function listOpenStack(entry: BranchEntry, entries: readonly BranchEntry[]): BranchEntry[] {
  const findRoot = (id: string, seen: readonly string[] = []): string => {
    const below = entries.find((candidate) => candidate.id === id)?.below ?? null;
    return below === null || seen.includes(below) ? id : findRoot(below, [...seen, id]);
  };
  const root = findRoot(entry.id);
  return entries.filter(({ id, pullRequest }) => pullRequest?.state === 'open' && findRoot(id) === root);
}

// Where the branch is in its stack, such as "2 of 3 · base #201 · #207 is stacked on it".
export function describeStackPlace(entry: BranchEntry, entries: readonly BranchEntry[]): Text | null {
  const below = entries.find(({ id }) => id === entry.below);
  if (entry.pullRequest === null) return below ? text('projects.changes.onTopOf', { branch: nameEntry(below) }) : null;
  const stack = listOpenStack(entry, entries);
  const position = stack.findIndex(({ id }) => id === entry.id) + 1;
  const above = entries.filter((candidate) => candidate.below === entry.id && !isOver(candidate));
  const [first] = above;
  const base = { branch: below ? nameEntry(below) : rawText(entry.pullRequest.baseRefName) };
  return joinTexts(
    [
      ...(position > 0 && stack.length > 1
        ? [text('projects.changes.stackPosition', { position, total: stack.length }), text('projects.changes.stackBase', base)]
        : [text('projects.changes.basedOn', base)]),
      ...(first && above.length === 1 ? [text('projects.changes.stackAbove', { branch: nameEntry(first) })] : []),
      ...(above.length > 1 ? [text('projects.changes.stackAboveSeveral', { count: above.length })] : []),
    ],
    ' · ',
  );
}
