import type { TreeRow } from './changed-file-tree.ts';
import { type FileChoice, type FileGroup, matchesFileChoice } from './changes-views.ts';

export interface FileStep {
  readonly position: number | null;
  readonly total: number;
  readonly previous: FileChoice | undefined;
  readonly next: FileChoice | undefined;
}

// Use the very rows the pane draws: hidden descendants and folders themselves do not take a step.
export function findFileStep(
  groups: readonly { readonly group: FileGroup; readonly rows: readonly TreeRow[] }[],
  chosen: FileChoice,
): FileStep {
  const files = groups.flatMap(({ group: { scope }, rows }) =>
    rows.flatMap(({ entry }) => (entry.kind === 'file' ? [{ file: entry.file, scope }] : [])),
  );
  const index = files.findIndex(({ file, scope }) => matchesFileChoice(chosen, file, scope));
  return {
    position: index === -1 ? null : index + 1,
    total: files.length,
    previous: index > 0 ? files[index - 1] : undefined,
    next: index === -1 ? undefined : files[index + 1],
  };
}
