import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';

const REPO_DIRECTORY = path.join(import.meta.dirname, '..', '..');

describe('update-board.ts', () => {
  it('runs without node_modules, as the board jobs do, and warns in the log and the summary of the run', () => {
    const checkout = createTemporaryDirectory();
    for (const part of ['package.json', 'src/shared', 'scripts/release']) {
      fs.cpSync(path.join(REPO_DIRECTORY, part), path.join(checkout, part), { recursive: true });
    }
    const summary = path.join(checkout, 'summary.md');

    const log = execFileSync(process.execPath, ['scripts/release/update-board.ts', 'release', '0.7.0'], {
      cwd: checkout,
      env: { PATH: process.env.PATH, BOARD_TOKEN: '', GITHUB_STEP_SUMMARY: summary },
      encoding: 'utf8',
    });

    const warning =
      'BOARD_TOKEN is not set, so the board was not updated. Add the secret, then: Run the Board workflow by hand with the version 0.7.0.';
    assert.equal(log, `::warning title=Board not updated::${warning}\n`);
    assert.equal(fs.readFileSync(summary, 'utf8'), `> [!WARNING]\n> ${warning}\n`);
  });
});
