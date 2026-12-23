import type { ChangedFile, Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// A branch whose changes can show: its worktree, and its name.
export interface BranchOption {
  readonly value: string;
  readonly label: string;
}

// A file of the list, with a key that no other one has.
export interface ChangedFileRow {
  readonly key: string;
  readonly file: ChangedFile;
}

export type DiffLineKind = 'meta' | 'hunk' | 'added' | 'removed' | 'context';

export interface DiffLine {
  readonly kind: DiffLineKind;
  readonly text: string;
}

// The lines of a diff to draw, and how many more it has.
export interface ShownDiff {
  readonly lines: readonly DiffLine[];
  readonly left: number;
}

// Why the last read failed, null once one works. count changes each time a screen reader is to say the reason. That is for
// a new reason, and for a read that the user asked for, not for each read that fails the same way.
export interface ReadFailure {
  readonly error: unknown;
  readonly count: number;
}

const MAX_DIFF_LINES = 4000;
const FILE_HEADER = /^(?:index |\+\+\+ |--- )/;
const STATUS_LABELS: Readonly<Partial<Record<string, Text>>> = {
  M: text('projects.changes.modified'),
  A: text('projects.changes.added'),
  D: text('projects.changes.deleted'),
  R: text('projects.changes.renamed'),
  C: text('projects.changes.copied'),
  U: text('projects.changes.untracked'),
};

// The own branch of the project, then those it tracks. Branches of the same name are told apart by their folder.
export function listBranchOptions({ branch, worktreePath, branches = [] }: Project): BranchOption[] {
  const all = [{ branch, worktreePath }, ...branches.filter((tracked) => tracked.worktreePath !== worktreePath)];
  return all.map((option) => ({
    value: option.worktreePath,
    label:
      all.filter((other) => other.branch === option.branch).length > 1
        ? `${option.branch} (${findFolderName(option.worktreePath)})`
        : option.branch,
  }));
}

function findFolderName(folderPath: string): string {
  return folderPath.split(/[/\\]/).findLast((part) => part !== '') ?? folderPath;
}

export function describeFileCount(count: number): Text {
  if (count === 0) return text('projects.changes.noChange');
  return count === 1 ? text('projects.changes.changedFile') : text('projects.changes.changedFiles', { count });
}

// What changed in a file, or the letter that git gives when devaim has no word for it.
export function describeFileStatus({ status }: ChangedFile): Text | string {
  return STATUS_LABELS[status] ?? status;
}

// A path is twice in the list when the file is deleted from the index and still on disk: once deleted, once new. Its
// second key ends with a character that no path holds.
export function listFileRows(files: readonly ChangedFile[]): ChangedFileRow[] {
  const listedPaths = new Set<string>();
  return files.map((file) => {
    const key = listedPaths.has(file.path) ? `${file.path}\0` : file.path;
    listedPaths.add(file.path);
    return { key, file };
  });
}

// The file the user chose, as the last read lists it: what changed in it can differ since, such as once it is staged.
export function findChosenFile(files: readonly ChangedFile[], chosen: ChangedFile): ChangedFile | undefined {
  const samePath = files.filter((file) => file.path === chosen.path);
  return samePath.find((file) => file.isUntracked === chosen.isUntracked) ?? samePath[0];
}

// The diff as git writes it, or, for a new file, its lines after a "+". Before the first hunk of a file, a line that
// starts with "---" or "+++" names the file. After it, the same line removes or adds text, such as an SQL comment.
export function parseDiff(diff: string): ShownDiff {
  const lines = diff.replace(/\n$/, '').split('\n');
  let isInHeader = false;
  return {
    lines: lines.slice(0, MAX_DIFF_LINES).map((line) => {
      if (line.startsWith('diff ')) isInHeader = true;
      else if (line.startsWith('@@')) isInHeader = false;
      return { kind: isInHeader ? classifyHeaderLine(line) : classifyHunkLine(line), text: line };
    }),
    left: Math.max(0, lines.length - MAX_DIFF_LINES),
  };
}

function classifyHeaderLine(line: string): DiffLineKind {
  return line.startsWith('diff ') || FILE_HEADER.test(line) ? 'meta' : 'context';
}

function classifyHunkLine(line: string): DiffLineKind {
  if (line.startsWith('@@')) return 'hunk';
  if (line.startsWith('+')) return 'added';
  return line.startsWith('-') ? 'removed' : 'context';
}

export function describeLinesLeft(count: number): Text {
  return count === 1 ? text('projects.changes.moreLine') : text('projects.changes.moreLines', { count });
}
