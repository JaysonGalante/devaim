import fs from 'node:fs';
import path from 'node:path';
import { readTextFile, writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import type { MemoryFileStore } from '../application/manage-memories.ts';

export function createMemoryFileStore(): MemoryFileStore {
  return {
    list(directory) {
      if (!fs.existsSync(directory)) return [];
      return fs.readdirSync(directory).map((fileName) => ({
        fileName,
        modifiedAt: fs.statSync(path.join(directory, fileName)).mtime.toISOString(),
      }));
    },
    read: (directory, fileName) => readTextFile(path.join(directory, fileName)),
    write: (directory, fileName, content) => writeFileAtomically(path.join(directory, fileName), content),
    remove: (directory, fileName) => fs.rmSync(path.join(directory, fileName), { force: true }),
  };
}
