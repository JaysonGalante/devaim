import { type Text, text } from '#shared/i18n/text.ts';

export type DiffLineKind = 'meta' | 'hunk' | 'added' | 'removed' | 'context';

export interface DiffLine {
  readonly kind: DiffLineKind;
  // The line without the sign that git puts before it.
  readonly text: string;
  // Its number in the file before the change, and after it. Null where the line is not in that file.
  readonly oldNumber: number | null;
  readonly newNumber: number | null;
}

// The lines of a diff to draw, and how many more it has.
export interface ShownDiff {
  readonly lines: readonly DiffLine[];
  readonly left: number;
}

const MAX_DIFF_LINES = 4000;
const HUNK_START = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
// The lines that name the file, whose path shows above the diff. The others of a header say more, such as a rename.
const FILE_NAME_LINE = /^(?:diff |index |--- |\+\+\+ )/;
const NO_NUMBER = { oldNumber: null, newNumber: null };
const LINE_SIGNS: Readonly<Partial<Record<DiffLineKind, string>>> = { added: '+', removed: '−' };
const LINE_MEANINGS: Readonly<Partial<Record<DiffLineKind, Text>>> = {
  added: text('projects.changes.addedLine'),
  removed: text('projects.changes.removedLine'),
};

// The lines of the diff of a file, as git writes it. Before the first hunk, a line that starts with "---" or "+++" names the
// file. After it, the same line removes or adds text, such as an SQL comment.
export function parseDiff(diff: string): ShownDiff {
  const lines: DiffLine[] = [];
  const next = { oldNumber: 0, newNumber: 0 };
  let isInHunk = false;
  let left = 0;
  for (const line of diff === '' ? [] : diff.replace(/\n$/, '').split('\n')) {
    const hunk = HUNK_START.exec(line);
    if (hunk) Object.assign(next, { oldNumber: Number(hunk[1]), newNumber: Number(hunk[2]) });
    if (hunk || line.startsWith('diff ')) isInHunk = hunk !== null;
    if (!isInHunk && FILE_NAME_LINE.test(line)) continue;
    if (lines.length === MAX_DIFF_LINES) left += 1;
    else if (hunk) lines.push({ kind: 'hunk', text: line, ...NO_NUMBER });
    else lines.push(isInHunk ? readHunkLine(line, next) : { kind: 'meta', text: line, ...NO_NUMBER });
  }
  return { lines, left };
}

// Reads a line of a hunk, and moves the numbers past it.
function readHunkLine(line: string, next: { oldNumber: number; newNumber: number }): DiffLine {
  const content = line.slice(1);
  switch (line[0]) {
    case '+':
      return { kind: 'added', text: content, oldNumber: null, newNumber: next.newNumber++ };
    case '-':
      return { kind: 'removed', text: content, oldNumber: next.oldNumber++, newNumber: null };
    case '\\':
      return { kind: 'meta', text: line, ...NO_NUMBER };
    default:
      return { kind: 'context', text: content, oldNumber: next.oldNumber++, newNumber: next.newNumber++ };
  }
}

// How many digits the longest number of the lines has, so that their columns take no more room.
export function countNumberDigits(lines: readonly DiffLine[]): number {
  const highest = lines.reduce((number, line) => Math.max(number, line.oldNumber ?? 0, line.newNumber ?? 0), 0);
  return String(highest).length;
}

export function findLineSign(kind: DiffLineKind): string {
  return LINE_SIGNS[kind] ?? '';
}

// What the sign of a line says to a screen reader.
export function describeLineSign(kind: DiffLineKind): Text | null {
  return LINE_MEANINGS[kind] ?? null;
}

export function describeLinesLeft(count: number): Text {
  return count === 1 ? text('projects.changes.moreLine') : text('projects.changes.moreLines', { count });
}
