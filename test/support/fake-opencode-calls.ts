import fs from 'node:fs';
import path from 'node:path';
import { createTemporaryDirectory } from './temporary.ts';

export function createFakeOpencodeRecord(): { recordPath: string; readCalls(): string[][] } {
  const recordPath = path.join(createTemporaryDirectory(), 'opencode-calls.jsonl');
  return {
    recordPath,
    readCalls: () =>
      fs.existsSync(recordPath)
        ? fs
            .readFileSync(recordPath, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line) as string[])
        : [],
  };
}
