import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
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

  // Node puts the whole command in its message, whose arguments can hold a token or the text of a report.
  itParam(
    'names a command that fails without a word, and never its arguments: ${value.end}',
    [
      { end: 'an exit code', script: 'process.exit(3)', message: 'failed with the exit code 3, without a message.' },
      { end: 'a signal', script: 'process.kill(process.pid, "SIGKILL")', message: 'was stopped by SIGKILL.' },
    ],
    async ({ script, message }) => {
      await assert.rejects(
        runCommand(process.execPath, ['-e', script, 'the text of a report'], { timeoutMs: 20_000 }),
        new Error(`${process.execPath} ${message}`),
      );
    },
  );

  it('says which command is not installed', async () => {
    await assert.rejects(runCommand('not-a-program', ['--token', 'secret']), new Error('spawn not-a-program ENOENT'));
  });
});
