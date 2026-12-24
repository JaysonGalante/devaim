import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTemporaryDirectory } from './temporary.ts';

export const FAKE_BIN_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin');
export const FAKE_OPENCODE = path.join(FAKE_BIN_DIRECTORY, 'opencode');

export function useFakeBinaries(): void {
  process.env.PATH = `${FAKE_BIN_DIRECTORY}${path.delimiter}${process.env.PATH ?? ''}`;
}

export function writeFakeProgram(script: string, { name = 'program' }: { name?: string } = {}): string {
  const programPath = path.join(createTemporaryDirectory(), name);
  fs.writeFileSync(programPath, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  return programPath;
}
