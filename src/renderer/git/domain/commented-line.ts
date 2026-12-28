import type { DiffLine, DiffLineKind } from '#shared/diff-lines.ts';

type CommentableKind = Exclude<DiffLineKind, 'hunk' | 'meta'>;

// A line as it was when the user commented on it, with what it takes to find it again once the file changed.
export interface CommentedLine {
  readonly kind: CommentableKind;
  readonly text: string;
  // Its number in the file before the change for a removed line, and in the file after it for the others.
  readonly number: number;
  // The lines around it in that file, as far as the diff shows them, the nearest first.
  readonly before: readonly string[];
  readonly after: readonly string[];
  // Which one it was among the lines with the same text that the diff showed in that file.
  readonly alike: { readonly index: number; readonly count: number };
}

// Gives the index of a commented line among the lines of a diff. Undefined once it is not there.
export type LineFinder = (commented: CommentedLine) => number | undefined;

// The lines of one of the two files that a diff compares, by their number.
type FileLines = ReadonlyMap<number, { readonly index: number; readonly text: string }>;

const NEIGHBOUR_COUNT = 3;
// A bracket or an empty line is everywhere in a file: alone, it does not tell a place from another one.
const HAS_WORDS = /[\p{L}\p{N}]/u;

// Whether the line is one of the file, and not the header of a hunk or what git says of the file.
export function isCommentable(line: DiffLine): line is DiffLine & { readonly kind: CommentableKind } {
  return line.kind !== 'hunk' && line.kind !== 'meta';
}

// The line at this index, as the user comments it. Null for a line that is not in the file.
export function readCommentedLine(lines: readonly DiffLine[], index: number): CommentedLine | null {
  const line = lines[index];
  if (!line || !isCommentable(line)) return null;
  const { kind, text } = line;
  const number = kind === 'removed' ? line.oldNumber : line.newNumber;
  if (number === null) return null;
  const fileLines = readFileLines(lines, kind === 'removed' ? 'oldNumber' : 'newNumber');
  const alike = listAlike(fileLines, text);
  return {
    kind,
    text,
    number,
    before: listNeighbours(fileLines, number, -1),
    after: listNeighbours(fileLines, number, 1),
    alike: { index: alike.indexOf(number), count: alike.length },
  };
}

// Finds the commented lines in a diff, which is another one than the diff they were commented in: the agent changed the
// file, committed it, or the user chose another view.
export function createLineFinder(lines: readonly DiffLine[]): LineFinder {
  const [before, after] = [readFileLines(lines, 'oldNumber'), readFileLines(lines, 'newNumber')];
  return (commented) => findLine(commented.kind === 'removed' ? before : after, commented);
}

function readFileLines(lines: readonly DiffLine[], numberName: 'oldNumber' | 'newNumber'): FileLines {
  return new Map(
    lines.flatMap((line, index) => {
      const number = line[numberName];
      return number === null ? [] : [[number, { index, text: line.text }] as const];
    }),
  );
}

function listNeighbours(fileLines: FileLines, number: number, step: 1 | -1): string[] {
  const neighbours: string[] = [];
  for (let distance = 1; distance <= NEIGHBOUR_COUNT; distance += 1) {
    const neighbour = fileLines.get(number + distance * step);
    if (!neighbour) break;
    neighbours.push(neighbour.text);
  }
  return neighbours;
}

// The line with the same text that has half of the same lines around it, or one of them when no other line has its text. The
// same text alone is not enough: a comment under the wrong line is worse than a comment that says that its line is gone.
// Among several, it is the one of the same rank if there are as many lines alike as before, then the one that has the most of
// the same lines around it, then the one of the same number. When none of these tells them apart, the line is gone.
function findLine(fileLines: FileLines, { text, number, before, after, alike }: CommentedLine): number | undefined {
  const neighbours = [
    ...before.map((neighbour, index) => ({ text: neighbour, offset: -index - 1 })),
    ...after.map((neighbour, index) => ({ text: neighbour, offset: index + 1 })),
  ].filter((neighbour) => HAS_WORDS.test(neighbour.text));
  const linesAlike = listAlike(fileLines, text);
  const isOnlyOne = linesAlike.length === 1 && HAS_WORDS.test(text);
  const candidates = linesAlike
    .map((candidate) => ({
      number: candidate,
      sameNeighbours: neighbours.filter((neighbour) => fileLines.get(candidate + neighbour.offset)?.text === neighbour.text).length,
    }))
    .filter(({ sameNeighbours }) => sameNeighbours * 2 >= neighbours.length || (isOnlyOne && sameNeighbours > 0));
  const mostSame = Math.max(...candidates.map(({ sameNeighbours }) => sameNeighbours));
  const best = candidates.filter(({ sameNeighbours }) => sameNeighbours === mostSame).map((candidate) => candidate.number);
  const sameRank = linesAlike.length === alike.count ? linesAlike[alike.index] : undefined;
  const found =
    candidates.find((candidate) => candidate.number === sameRank)?.number ??
    (best.length === 1 ? best[0] : best.find((candidate) => candidate === number));
  return found === undefined ? undefined : fileLines.get(found)?.index;
}

// The numbers of the lines with this text, from the top of the file.
function listAlike(fileLines: FileLines, text: string): number[] {
  return [...fileLines].filter(([, line]) => line.text === text).map(([number]) => number);
}
