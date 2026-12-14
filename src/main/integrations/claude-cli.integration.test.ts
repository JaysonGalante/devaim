import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createFakeClaudeCode } from '#test-support/fake-claude-code.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { CLAUDE_INSTALLER_URL, createClaudeCli, createClaudeExecutableFinder } from './claude-cli.ts';

describe('createClaudeExecutableFinder', () => {
  it('finds the claude of the native installer when the PATH of the app has none', () => {
    const homedir = createTemporaryDirectory();
    const installedPath = createFakeClaudeCode(createNativeInstallerFolder(homedir));
    const findExecutable = createClaudeExecutableFinder({
      homedir,
      searchPath: () => createTemporaryDirectory(),
      fetchNpmGlobalPrefix: async () => null,
    });

    const executablePath = findExecutable();

    assert.equal(executablePath, installedPath);
  });

  it('asks npm for its global folder once, however many times devaim looks for claude', async () => {
    let npmQueryCount = 0;
    const findExecutable = createClaudeExecutableFinder({
      homedir: createTemporaryDirectory(),
      searchPath: () => '',
      fetchNpmGlobalPrefix: async () => {
        npmQueryCount += 1;
        return null;
      },
    });

    findExecutable();
    await setImmediate();
    findExecutable();

    assert.equal(npmQueryCount, 1);
  });

  it('finds the claude of the global folder of npm once npm answered, without waiting for it', async () => {
    const npmGlobalPrefix = createTemporaryDirectory();
    fs.mkdirSync(path.join(npmGlobalPrefix, 'bin'));
    const installedPath = createFakeClaudeCode(path.join(npmGlobalPrefix, 'bin'));
    const npmAnswer = Promise.withResolvers<string | null>();
    const findExecutable = createClaudeExecutableFinder({
      homedir: createTemporaryDirectory(),
      searchPath: () => '',
      fetchNpmGlobalPrefix: () => npmAnswer.promise,
    });

    const pathBeforeTheAnswer = findExecutable();
    npmAnswer.resolve(npmGlobalPrefix);
    await setImmediate();
    const pathAfterTheAnswer = findExecutable();

    assert.deepEqual({ pathBeforeTheAnswer, pathAfterTheAnswer }, { pathBeforeTheAnswer: null, pathAfterTheAnswer: installedPath });
  });

  it('finds nothing when the forced path has no claude yet', () => {
    const homedir = createTemporaryDirectory();
    createFakeClaudeCode(createNativeInstallerFolder(homedir));
    const findExecutable = createClaudeExecutableFinder({ homedir, overridePath: path.join(createTemporaryDirectory(), 'claude') });

    const executablePath = findExecutable();

    assert.equal(executablePath, null);
  });
});

describe('createClaudeCli', () => {
  it('reads the account and the plan of the Claude Code it found', async () => {
    const executablePath = createFakeClaudeCode(createTemporaryDirectory(), { plan: 'pro' });
    const claude = createClaudeCli({
      homedir: createTemporaryDirectory(),
      installerUrl: CLAUDE_INSTALLER_URL,
      findExecutable: () => executablePath,
    });

    const account = await claude.fetchAccount();

    assert.deepEqual(account, {
      isInstalled: true,
      isLoggedIn: true,
      authMethod: 'claude.ai',
      email: 'demo@acme.dev',
      organization: 'Acme',
      plan: 'pro',
    });
  });
});

function createNativeInstallerFolder(homedir: string): string {
  const directory = path.join(homedir, '.local', 'bin');
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}
