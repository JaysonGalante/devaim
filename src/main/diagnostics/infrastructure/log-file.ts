import fs from 'node:fs';
import path from 'node:path';
import type { LogFile } from '../application/ports.ts';

const LOG_FILE = 'devaim.log';
const OLD_LOG_FILE = 'devaim.old.log';
const MAX_BYTES = 1024 * 1024;

// The last lines are in devaim.log, and those before in devaim.old.log: a full file takes the place of the old one, whose
// lines go. Only the user can read them.
export function createLogFile({ directory, maxBytes = MAX_BYTES }: { directory: string; maxBytes?: number }): LogFile {
  const filePath = path.join(directory, LOG_FILE);
  return {
    append(lines) {
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const size = readSize(filePath);
      if (size > 0 && size + Buffer.byteLength(lines) > maxBytes) fs.renameSync(filePath, path.join(directory, OLD_LOG_FILE));
      fs.appendFileSync(filePath, lines, { mode: 0o600 });
    },
  };
}

function readSize(filePath: string): number {
  return fs.statSync(filePath, { throwIfNoEntry: false })?.size ?? 0;
}
