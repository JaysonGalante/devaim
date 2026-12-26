import type { BranchChanges, BranchCommit, ChangedFile, DiffScope, LineCount } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { UnreachableCaseError } from '#shared/errors.ts';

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

// Files under one title, whose diffs show the same kind of change.
export interface FileGroup {
  readonly title: Text;
  readonly scope: DiffScope;
  readonly files: readonly ChangedFile[];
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
export function findDefaultView({ committed }: BranchChanges): ChangesViewId {
  return committed && (committed.commits.length > 0 || committed.files.length > 0) ? 'branch' : 'uncommitted';
}

// The files that a view lists. A group without a file does not show.
export function listFileGroups(view: ChangesViewId, changes: BranchChanges, commit: BranchCommit | undefined): FileGroup[] {
  return listGroups(view, changes, commit).filter(({ files }) => files.length > 0);
}

function listGroups(view: ChangesViewId, { uncommitted, committed }: BranchChanges, commit: BranchCommit | undefined): FileGroup[] {
  const notCommitted: FileGroup = { title: text('projects.changes.notCommitted'), scope: UNCOMMITTED, files: uncommitted };
  switch (view) {
    case 'uncommitted':
      return [notCommitted];
    case 'branch':
      return [notCommitted, { title: text('projects.changes.committed'), scope: COMMITTED, files: committed?.files ?? [] }];
    case 'commits': {
      if (!commit) return [];
      const title = text('projects.changes.filesOfCommit', { commit: commit.shortHash });
      return [{ title, scope: { kind: 'commit', hash: commit.hash }, files: commit.files }];
    }
    default:
      throw new UnreachableCaseError(view);
  }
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

// The commit the user chose, as the last read lists it. An amend and a rebase change its hash, and keep the time it was
// written. An agent can write several commits in one second: only their subject then tells them apart.
export function findChosenCommit(commits: readonly BranchCommit[], chosen: BranchCommit): BranchCommit | undefined {
  const sameTime = commits.filter(({ authoredAt }) => authoredAt === chosen.authoredAt);
  return (
    commits.find(({ hash }) => hash === chosen.hash) ??
    sameTime.find(({ subject }) => subject === chosen.subject) ??
    (sameTime.length === 1 ? sameTime[0] : undefined)
  );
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

export function countCommitLines({ files }: BranchCommit): LineCount {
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
