import fs from 'node:fs';
import path from 'node:path';
import type { DevaimSession } from './launch-devaim.ts';

const LINE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z (info|warning|error) +(\S.*)$/;

// The lines of the log of devaim, each with its level. It fails on a line that has no time or no level.
export function readLog({ rootPath }: Pick<DevaimSession, 'rootPath'>): Array<{ level: string | undefined; message: string }> {
  const lines = fs
    .readFileSync(path.join(rootPath, 'user-data', 'logs', 'devaim.log'), 'utf8')
    .trimEnd()
    .split('\n');
  return lines.map((line) => {
    const [, level, message] = LINE.exec(line) ?? [];
    if (message === undefined) throw new Error(`This line of the log has no time or no level: ${line}`);
    return { level, message };
  });
}
