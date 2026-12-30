import type { BranchChanges, BranchCommit, ChangedFile, ChangesPlace, DiffScope, LineCount } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type CommitIdentity, type ReviewComment, findPlace, isOnCommit } from './review-comments.ts';

export type ChangesViewId = 'uncommitted' | 'branch' | 'commits';

export interface ChangesViewOption {
  readonly value: ChangesViewId;
  readonly label: Text;
}

// A file, and which of its changes the diff shows.
export interface FileChoice {
  readonly file: ChangedFile;
  readonly scope: DiffScope;
}

// A branch-wide diff uses the same base as the file list, including when that list fell back to the repository base.
export function placeForDiff(place: ChangesPlace, scope: DiffScope, comparisonBase: string): ChangesPlace {
  if (scope.kind !== 'committed' || place.stackedOn?.name === comparisonBase) return place;
  return { ...place, stackedOn: { name: comparisonBase } };
}

// Files under one title, whose diffs show the same kind of change.
export interface FileGroup {
  readonly id: 'uncommitted' | 'committed' | 'commit' | 'other';
  readonly title: Text;
  readonly scope: DiffScope;
  readonly files: readonly ChangedFile[];
}

export function matchesFileChoice(choice: FileChoice | undefined, file: ChangedFile, scope: DiffScope): boolean {
  return choice?.file === file && choice.scope === scope;
}

export const CHANGES_VIEWS: readonly ChangesViewOption[] = [
  { value: 'uncommitted', label: text('projects.changes.viewUncommitted') },
  { value: 'branch', label: text('projects.changes.viewBranch') },
  { value: 'commits', label: text('projects.changes.viewCommits') },
];
const UNCOMMITTED: DiffScope = { kind: 'uncommitted' };
const COMMITTED: DiffScope = { kind: 'committed' };

export function findChangesView(value: string | null): ChangesViewId | null {
  return CHANGES_VIEWS.find((view) => view.value === value)?.value ?? null;
}

// The view that shows until the user chooses one.
export function findDefaultView(changes: BranchChanges): ChangesViewId {
  return hasCommittedChanges(changes) ? 'branch' : 'uncommitted';
}

export function hasCommittedChanges({ committed }: BranchChanges): boolean {
  return committed !== null && (committed.commits.length > 0 || committed.files.length > 0);
}

// The files that a view lists. A group without a file does not show. A file that the user commented on stays in a group of its
// own once nothing changes in it, so that its comments stay within reach.
export function listFileGroups(
  view: ChangesViewId,
  changes: BranchChanges,
  commit: BranchCommit | undefined,
  comments: readonly ReviewComment[] = [],
): FileGroup[] {
  return listGroups(view, changes, commit, comments).filter(({ files }) => files.length > 0);
}

function listGroups(
  view: ChangesViewId,
  changes: BranchChanges,
  commit: BranchCommit | undefined,
  comments: readonly ReviewComment[],
): FileGroup[] {
  const { uncommitted, committed } = changes;
  const viewComments = listViewComments(view, changes, commit, comments);
  const notCommitted: FileGroup = {
    id: 'uncommitted',
    title: text('projects.changes.notCommitted'),
    scope: UNCOMMITTED,
    files: uncommitted,
  };
  switch (view) {
    case 'uncommitted':
      return [notCommitted, buildOtherGroup(UNCOMMITTED, uncommitted, viewComments)];
    case 'branch':
      return [
        notCommitted,
        { id: 'committed', title: text('projects.changes.committed'), scope: COMMITTED, files: committed?.files ?? [] },
        buildOtherGroup(UNCOMMITTED, [...uncommitted, ...(committed?.files ?? [])], viewComments),
      ];
    case 'commits': {
      if (!commit) return [];
      const title = text('projects.changes.filesOfCommit', { commit: commit.shortHash });
      const scope: DiffScope = { kind: 'commit', hash: commit.hash };
      return [{ id: 'commit', title, scope, files: commit.files }, buildOtherGroup(scope, commit.files, viewComments)];
    }
    default:
      throw new UnreachableCaseError(view);
  }
}

// The comments that belong to a view. Whole branch has them all, and a commit those written on it. Uncommitted has those
// written on what was not committed yet, even once it is, and those on a file that no commit changes.
export function listViewComments(
  view: ChangesViewId,
  { committed }: BranchChanges,
  commit: BranchCommit | undefined,
  comments: readonly ReviewComment[],
): readonly ReviewComment[] {
  switch (view) {
    case 'uncommitted': {
      const committedPaths = listPaths(committed?.files ?? []);
      return comments.filter((comment) => {
        const { path, origin } = findPlace(comment);
        return origin.kind === 'uncommitted' || !committedPaths.has(path);
      });
    }
    case 'branch':
      return comments;
    case 'commits':
      return commit ? comments.filter((comment) => isOnCommit(findPlace(comment), commit)) : [];
    default:
      throw new UnreachableCaseError(view);
  }
}

// The files that have comments and that are not among those changed. Git has no letter for them, and their diff is empty.
function buildOtherGroup(scope: DiffScope, changedFiles: readonly ChangedFile[], comments: readonly ReviewComment[]): FileGroup {
  const changedPaths = listPaths(changedFiles);
  const paths = [...new Set(comments.map((comment) => findPlace(comment).path))].filter((path) => !changedPaths.has(path));
  return {
    id: 'other',
    title: text('projects.changes.otherFiles'),
    scope,
    files: paths.map((path) => ({ path, status: '', isUntracked: false })),
  };
}

// The paths of these files, and those that they had before their rename.
function listPaths(files: readonly ChangedFile[]): ReadonlySet<string | undefined> {
  return new Set(files.flatMap(({ path, previousPath }) => [path, previousPath]));
}

// The file the user chose, as the last read lists it. What changed in it can differ since, such as once it is staged. Once
// the agent commits it, it is among the committed files. Once the agent renames it, it has another path.
export function findChosenFile(groups: readonly FileGroup[], { file, scope }: FileChoice): FileChoice | undefined {
  const listed = groups.flatMap((group) => group.files.map((candidate) => ({ file: candidate, scope: group.scope })));
  const samePath = listed.filter((candidate) => candidate.file.path === file.path);
  const sameGroup = samePath.filter((candidate) => candidate.scope.kind === scope.kind);
  return (
    sameGroup.find((candidate) => candidate.file.isUntracked === file.isUntracked) ??
    sameGroup[0] ??
    samePath[0] ??
    listed.find((candidate) => candidate.file.previousPath === file.path)
  );
}

// The latest change of a file, and the view that shows it: the one of the user, or else the whole branch. A commit can be older than what
// is not committed yet.
export function findLatestChange(
  changes: BranchChanges,
  view: ChangesViewId,
  path: string,
): { readonly view: ChangesViewId; readonly choice: FileChoice } | null {
  const views: ChangesViewId[] = view === 'uncommitted' ? ['uncommitted', 'branch'] : ['branch'];
  for (const candidate of views) {
    for (const { files, scope } of listFileGroups(candidate, changes, undefined)) {
      const file = files.find((one) => one.path === path);
      if (file) return { view: candidate, choice: { file, scope } };
    }
  }
  return null;
}

// A commit that the user chose or commented on, as the last read lists it. An amend and a rebase change its hash, and keep the
// time it was written. An agent can write several commits in one second: their subject then tells them apart, and their hash
// tells those of the same subject. The only commit of that second is taken for it, as an amend can change its subject.
export function findChosenCommit(commits: readonly BranchCommit[], chosen: CommitIdentity): BranchCommit | undefined {
  const sameTime = commits.filter(({ authoredAt }) => authoredAt === chosen.authoredAt);
  const sameSubject = sameTime.filter(({ subject }) => subject === chosen.subject);
  const hasSameHash = ({ hash }: BranchCommit) => hash === chosen.hash;
  return sameSubject.find(hasSameHash) ?? sameSubject[0] ?? commits.find(hasSameHash) ?? (sameTime.length === 1 ? sameTime[0] : undefined);
}

// What to say in place of the diff while no file is chosen.
export function describeNoDiff(view: ChangesViewId, changes: BranchChanges, commit: BranchCommit | undefined): Text | null {
  if (listFileGroups(view, changes, commit).length > 0) return text('projects.changes.chooseFile');
  switch (view) {
    case 'uncommitted':
      return text('projects.changes.clean');
    case 'branch':
      return changes.committed ? text('projects.changes.nothingOnBranch') : null;
    case 'commits':
      if (commit) return text('projects.changes.emptyCommit');
      if (!changes.committed) return null;
      return text(changes.committed.commits.length > 0 ? 'projects.changes.chooseCommit' : 'projects.changes.noCommit');
    default:
      throw new UnreachableCaseError(view);
  }
}

// Why a view cannot tell what the branch changes. Null when it can, or when it does not have to.
export function describeMissingBase(view: ChangesViewId, { baseBranch, committed }: BranchChanges): Text | null {
  return view === 'uncommitted' || committed ? null : text('errors.git.branchStartNotFound', { branch: baseBranch });
}

// How much a branch changes: what its commits do, and what is not committed yet.
export interface ChangesSummary {
  readonly fileCount: number;
  readonly lines: LineCount;
}

export function summarizeChanges({ uncommitted, committed }: BranchChanges): ChangesSummary {
  const files = [...(committed?.files ?? []), ...uncommitted];
  return { fileCount: new Set(files.map(({ path }) => path)).size, lines: countLines(files) };
}

export function countCommitLines({ files }: BranchCommit): LineCount {
  return countLines(files);
}

function countLines(files: readonly ChangedFile[]): LineCount {
  return files.reduce(
    (total, { lines }) => ({ added: total.added + (lines?.added ?? 0), removed: total.removed + (lines?.removed ?? 0) }),
    { added: 0, removed: 0 },
  );
}

export function hasLines({ added, removed }: LineCount): boolean {
  return added > 0 || removed > 0;
}

export function describeLineCount({ added, removed }: LineCount): Text {
  const addedText = added === 1 ? text('projects.changes.lineAdded') : text('projects.changes.linesAdded', { count: added });
  const removedText = removed === 1 ? text('projects.changes.lineRemoved') : text('projects.changes.linesRemoved', { count: removed });
  return joinTexts([...(added > 0 ? [addedText] : []), ...(removed > 0 ? [removedText] : [])], ', ');
}
