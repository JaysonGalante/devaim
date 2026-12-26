import type { ChangedFile, LineCount } from '#shared/contract';

// The files of a change, and the index of the first token after them.
export interface FileChanges {
  readonly files: ChangedFile[];
  readonly end: number;
}

const RAW_ENTRY = /^\n?:\d+ \d+ [0-9a-f]+ [0-9a-f]+ ([A-Z])\d*$/;
const LINE_COUNT_ENTRY = /^\n?(\d+|-)\s(\d+|-)\s/;
const STATUSES_WITH_TWO_PATHS = ['R', 'C'];

export function parseFileChanges(output: string): ChangedFile[] {
  return readFileChanges(output.split('\0')).files;
}

// Reads what git writes with --raw --numstat -z, from a token on: what changed in each file, then how many lines. The paths
// are tokens of their own, so they are taken by their place: a path can look like anything.
export function readFileChanges(tokens: readonly string[], start = 0): FileChanges {
  const files = new Map<string, ChangedFile>();
  let index = start;
  while (index < tokens.length) {
    const token = tokens[index] ?? '';
    const status = RAW_ENTRY.exec(token)?.[1];
    const lineCount = LINE_COUNT_ENTRY.exec(token);
    if (status) {
      const hasTwoPaths = STATUSES_WITH_TWO_PATHS.includes(status);
      const path = tokens[index + (hasTwoPaths ? 2 : 1)] ?? '';
      const previousPath = status === 'R' ? tokens[index + 1] : undefined;
      files.set(path, { path, status, isUntracked: false, ...(previousPath && { previousPath }) });
      index += hasTwoPaths ? 3 : 2;
    } else if (lineCount) {
      const path = token.slice(lineCount[0].length);
      const file = files.get(path || (tokens[index + 2] ?? ''));
      const lines = readLineCount(lineCount);
      if (file && lines) file.lines = lines;
      index += path ? 1 : 3;
    } else if (token === '') index += 1;
    else break;
  }
  return { files: [...files.values()], end: index };
}

// Git writes a dash for a file whose lines it does not count, such as an image.
function readLineCount([, added = '', removed = '']: RegExpExecArray): LineCount | null {
  return added === '-' ? null : { added: Number(added), removed: Number(removed) };
}
