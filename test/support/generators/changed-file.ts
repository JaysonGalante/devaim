import type { ChangedFile } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateChangedFile(overrides: Partial<ChangedFile> = {}): ChangedFile {
  return { path: `src/file-${generateNumber()}.ts`, status: 'M', isUntracked: false, ...overrides };
}
