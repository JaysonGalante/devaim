import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { RerunState } from './retried-tests.ts';

const SCRIPT = path.join(import.meta.dirname, 'check-retried-tests.ts');
const KEY = 'test/e2e/shell.e2e.test.ts:12:3';

describe('check-retried-tests.ts', () => {
  it('passes when a run passed the test', () => {
    const { status, stderr } = checkRuns([{}, { [KEY]: { name: 'is flaky', passed_on_attempt: 1, children: [] } }]);

    assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
  });

  it('fails, names each test that no run passed, and says what to do', () => {
    const neverPasses = { name: 'never passes', passed_on_attempt: 0, children: [] };

    const { status, stderr } = checkRuns([{}, { [KEY]: neverPasses, [`${KEY}:(1)`]: { ...neverPasses, name: 'never passes either' } }]);

    assert.equal(status, 1);
    assert.equal(
      stderr,
      [
        'Node counts these end-to-end tests as passed, but no run passed them:',
        '- never passes (test/e2e/shell.e2e.test.ts)',
        '- never passes either (test/e2e/shell.e2e.test.ts)',
        'Node can mix up the tests of a file that has a suite inside a suite. Take the nested suites out of that file.\n',
      ].join('\n'),
    );
  });
});

function checkRuns(runs: RerunState): { status: number | null; stderr: string } {
  const stateFile = path.join(createTemporaryDirectory(), 'runs.json');
  fs.writeFileSync(stateFile, JSON.stringify(runs));
  const { status, stderr } = spawnSync(process.execPath, [SCRIPT, stateFile], { encoding: 'utf8' });
  return { status, stderr };
}
