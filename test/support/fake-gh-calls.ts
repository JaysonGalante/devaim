import fs from 'node:fs';
import path from 'node:path';
import { useFakeGhVariables } from './fake-release.ts';
import { createTemporaryDirectory } from './temporary.ts';

export interface RecordedGhCall {
  args: string[];
  body: string | null;
}

export function recordFakeGhCalls(): () => RecordedGhCall[] {
  const recordPath = path.join(createTemporaryDirectory(), 'gh-calls.jsonl');
  useFakeGhVariables({ DEVAIM_FAKE_GH_RECORD: recordPath });
  return () => readRecordedGhCalls(recordPath);
}

export function readRecordedGhCalls(recordPath: string): RecordedGhCall[] {
  if (!fs.existsSync(recordPath)) return [];
  return fs
    .readFileSync(recordPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RecordedGhCall);
}
