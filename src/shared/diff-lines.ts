export type DiffLineKind = 'meta' | 'hunk' | 'added' | 'removed' | 'context';

export interface DiffLine {
  readonly kind: DiffLineKind;
  // The line without the sign that git puts before it.
  readonly text: string;
  // Its number in the file before the change, and after it. Null where the line is not in that file.
  readonly oldNumber: number | null;
  readonly newNumber: number | null;
}

const LINE_SIGNS: Readonly<Partial<Record<DiffLineKind, string>>> = { added: '+', removed: '−' };
const HUNK_START = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
// The lines that name the file, whose path shows above the diff. The others of a header say more, such as a rename.
const FILE_NAME_LINE = /^(?:diff |index |--- |\+\+\+ )/;
const NO_NUMBER = { oldNumber: null, newNumber: null };

// The lines of the diff of a file, as git writes it. Before the first hunk, a line that starts with "---" or "+++" names the
// file. After it, the same line removes or adds text, such as an SQL comment.
export function* readDiffLines(diff: string): Generator<DiffLine> {
  const next = { oldNumber: 0, newNumber: 0 };
  let isInHunk = false;
  for (const line of diff === '' ? [] : diff.replace(/\n$/, '').split('\n')) {
    const hunk = HUNK_START.exec(line);
    if (hunk) Object.assign(next, { oldNumber: Number(hunk[1]), newNumber: Number(hunk[2]) });
    if (hunk || line.startsWith('diff ')) isInHunk = hunk !== null;
    if (hunk) yield { kind: 'hunk', text: line, ...NO_NUMBER };
    else if (isInHunk) yield readHunkLine(line, next);
    else if (!FILE_NAME_LINE.test(line)) yield { kind: 'meta', text: line, ...NO_NUMBER };
  }
}

// What shows before the text of a line.
export function findLineSign(kind: DiffLineKind): string {
  return LINE_SIGNS[kind] ?? '';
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
