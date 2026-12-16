import fs from 'node:fs';
import path from 'node:path';
import { readTextFile, writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import type { MemoryFileStore } from '../application/manage-memories.ts';
import { buildMemoryIndexPath } from '../domain/memory.ts';

export function createMemoryFileStore({ directory }: { directory: () => string }): MemoryFileStore {
  return {
    directory,
    indexPath: () => buildMemoryIndexPath(directory()),
    list() {
      const folder = directory();
      if (!fs.existsSync(folder)) return [];
      return fs.readdirSync(folder).map((fileName) => ({
        fileName,
        modifiedAt: fs.statSync(path.join(folder, fileName)).mtime.toISOString(),
      }));
    },
    read: (fileName) => readTextFile(path.join(directory(), fileName)),
    write: (fileName, content) => writeFileAtomically(path.join(directory(), fileName), content),
    remove: (fileName) => fs.rmSync(path.join(directory(), fileName), { force: true }),
  };
}
