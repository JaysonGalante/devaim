import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FAKE_BIN_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin');

export function useFakeBinaries(): void {
  process.env.PATH = `${FAKE_BIN_DIRECTORY}${path.delimiter}${process.env.PATH ?? ''}`;
}
