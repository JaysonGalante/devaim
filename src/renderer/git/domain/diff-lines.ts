import { type DiffLine, type DiffLineKind, readDiffLines } from '#shared/diff-lines.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// The lines of a diff to draw, and how many more it has.
export interface ShownDiff {
  readonly lines: readonly DiffLine[];
  readonly left: number;
}

const MAX_DIFF_LINES = 4000;
const LINE_MEANINGS: Readonly<Partial<Record<DiffLineKind, Text>>> = {
  added: text('projects.changes.addedLine'),
  removed: text('projects.changes.removedLine'),
};

// The lines of the diff of a file to draw.
export function parseDiff(diff: string): ShownDiff {
  const lines: DiffLine[] = [];
  let left = 0;
  for (const line of readDiffLines(diff)) {
    if (lines.length === MAX_DIFF_LINES) left += 1;
    else lines.push(line);
  }
  return { lines, left };
}

// How many digits the longest number of the lines has, so that their columns take no more room.
export function countNumberDigits(lines: readonly DiffLine[]): number {
  const highest = lines.reduce((number, line) => Math.max(number, line.oldNumber ?? 0, line.newNumber ?? 0), 0);
  return String(highest).length;
}

// What the sign of a line says to a screen reader.
export function describeLineSign(kind: DiffLineKind): Text | null {
  return LINE_MEANINGS[kind] ?? null;
}

// What shows the lines of a long diff that do not show yet.
export function describeHiddenLines(count: number): Text {
  return count === 1 ? text('projects.changes.showMoreLine') : text('projects.changes.showMoreLines', { count });
}

export function describeLinesLeft(count: number): Text {
  return count === 1 ? text('projects.changes.moreLine') : text('projects.changes.moreLines', { count });
}
