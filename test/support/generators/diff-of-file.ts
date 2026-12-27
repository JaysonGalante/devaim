import type { DiffOfFile } from '#shared/contract';

// The change of a file, whose hunks are all that the test looks at.
export function generateDiffOfFile(hunks: string, overrides: Partial<DiffOfFile> = {}): DiffOfFile {
  return { hunks, wholeFile: null, ...overrides };
}
