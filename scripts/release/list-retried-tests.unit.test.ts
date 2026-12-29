import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';

const SCRIPT = path.join(import.meta.dirname, 'list-retried-tests.ts');
// Its second test fails the first time that it runs.
const TEST_FILE = `
import fs from 'node:fs';
import { describe, it } from 'node:test';
describe('a suite', () => {
  it('passes', () => {});
  it('passes the second time', () => {
    if (fs.existsSync('ran')) return;
    fs.writeFileSync('ran', '');
    throw new Error('the first time');
  });
});
`;

describe('list-retried-tests.ts', () => {
  it('warns in the log and the summary of the run, from the state file that Node writes', () => {
    const { folder, stateFile } = createTests();
    const firstRun = runTests(folder, stateFile);
    const secondRun = runTests(folder, stateFile);

    const { log, summary } = listRetriedTests(folder, stateFile);

    const advice =
      'These end-to-end tests failed, then passed in a later run. Open an issue for each one: it can hide a real fault of devaim.';
    const item = '- passes the second time (flaky.test.js, passed in run 2)';
    assert.deepEqual([firstRun, secondRun], [1, 0]);
    assert.equal(log, `::warning title=End-to-end tests ran again::${advice}%0A${item}\n`);
    assert.equal(summary, `> [!WARNING]\n> ${advice}\n> ${item}\n`);
  });

  it('adds nothing to the summary when every test passed in the first run', () => {
    const { folder, stateFile } = createTests();
    fs.writeFileSync(path.join(folder, 'ran'), '');
    const firstRun = runTests(folder, stateFile);

    const { log, summary } = listRetriedTests(folder, stateFile);

    assert.equal(firstRun, 0);
    assert.equal(log, 'No end-to-end test passed only after a retry.\n');
    assert.equal(summary, '');
  });
});

function createTests(): { folder: string; stateFile: string } {
  const folder = createTemporaryDirectory();
  fs.writeFileSync(path.join(folder, 'package.json'), '{ "type": "module" }');
  fs.writeFileSync(path.join(folder, 'flaky.test.js'), TEST_FILE);
  return { folder, stateFile: path.join(folder, 'runs.json') };
}

// Without NODE_TEST_CONTEXT, which this test runner sets: with it, the tests would report to this run.
function runTests(folder: string, stateFile: string): number | null {
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  return spawnSync(process.execPath, ['--test', `--test-rerun-failures=${stateFile}`, 'flaky.test.js'], { cwd: folder, env }).status;
}

function listRetriedTests(folder: string, stateFile: string): { log: string; summary: string } {
  const summaryFile = path.join(folder, 'summary.md');
  fs.writeFileSync(summaryFile, '');
  const env = { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: summaryFile };
  const log = execFileSync(process.execPath, [SCRIPT, stateFile], { env, encoding: 'utf8' });
  return { log, summary: fs.readFileSync(summaryFile, 'utf8') };
}
