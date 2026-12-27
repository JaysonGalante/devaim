import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CommandTooSlowError, runCommand } from './run-command.ts';

describe('runCommand', () => {
  it('stops a command that takes too long, and says so in words', async () => {
    const start = Date.now();

    await assert.rejects(
      runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 20_000)'], { timeoutMs: 500 }),
      new CommandTooSlowError(process.execPath, 500),
    );

    assert.ok(Date.now() - start < 10_000);
  });

  it('gives what a command says when it fails', async () => {
    const script = 'console.error("no such branch"); process.exit(3)';

    await assert.rejects(runCommand(process.execPath, ['-e', script], { timeoutMs: 20_000 }), new Error('no such branch'));
  });
});
