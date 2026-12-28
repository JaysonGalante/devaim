import { type DiffLine, readDiffLines } from './diff-lines.ts';

// Something about the two files that a diff compares.
export interface DiffSides<Value> {
  readonly before: Value;
  readonly after: Value;
}

// Each token is an element in the page. A diff of 4,000 lines of code has about 30,000: more is data, such as a long list of numbers.
const MAX_TOKENS = 60_000;

// The two files, from a diff with every line around the changes.
export function readDiffSides(wholeFile: string): DiffSides<string> {
  const before: string[] = [];
  const after: string[] = [];
  for (const { oldNumber, newNumber, text } of readDiffLines(wholeFile)) {
    if (oldNumber !== null) before.push(text);
    if (newNumber !== null) after.push(text);
  }
  return { before: before.join('\n'), after: after.join('\n') };
}

// Gives each line of a diff its tokens, from those of the two files. Undefined for a line that is in neither, such as the header
// of a hunk, for one with another text there, as the agent can write in the file between the two reads, and past MAX_TOKENS.
export function placeTokens<Token extends { readonly text: string }>(
  lines: readonly DiffLine[],
  { before, after }: DiffSides<ReadonlyArray<readonly Token[]>>,
): Array<readonly Token[] | undefined> {
  let left = MAX_TOKENS;
  return lines.map(({ text, oldNumber, newNumber }) => {
    const tokens = newNumber === null ? before[(oldNumber ?? 0) - 1] : after[newNumber - 1];
    if (tokens?.map((token) => token.text).join('') !== text) return undefined;
    left -= tokens.length;
    return left >= 0 ? tokens : undefined;
  });
}
