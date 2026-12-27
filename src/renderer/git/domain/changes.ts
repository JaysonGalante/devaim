import type { ChangedFile } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// A file of the list, with a key that no other one has.
export interface ChangedFileRow {
  readonly key: string;
  readonly file: ChangedFile;
}

// Why the last read failed, null once one works. count changes each time a screen reader is to say the reason. That is for
// a new reason, and for a read that the user asked for, not for each read that fails the same way.
export interface ReadFailure {
  readonly error: unknown;
  readonly count: number;
}

const STATUS_LABELS: Readonly<Partial<Record<string, Text>>> = {
  M: text('projects.changes.modified'),
  A: text('projects.changes.added'),
  D: text('projects.changes.deleted'),
  R: text('projects.changes.renamed'),
  C: text('projects.changes.copied'),
  U: text('projects.changes.untracked'),
};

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
