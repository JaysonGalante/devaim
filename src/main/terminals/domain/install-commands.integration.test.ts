import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { buildClaudeInstallCommand, buildInstallCommand } from './install-commands.ts';

describe('the Ollama install on Linux', () => {
  itParam(
    'fails instead of reporting success when ${value.label}',
    [
      { label: 'curl is missing', curlScript: null, expectedOutput: /Install curl first: sudo apt install curl/ },
      { label: 'the download fails', curlScript: '#!/bin/sh\nexit 22\n', expectedOutput: /^$/ },
    ],
    ({ curlScript, expectedOutput }) => {
      const binDirectory = createTemporaryDirectory('devaim-install-');
      if (curlScript) fs.writeFileSync(path.join(binDirectory, 'curl'), curlScript, { mode: 0o755 });
      const { command, args } = buildInstallCommand('ollama-install', 'linux');

      const result = spawnSync(`/bin/${command}`, args, { env: { PATH: binDirectory }, encoding: 'utf8' });

      assert.notEqual(result.status, 0);
      assert.match(result.stdout, expectedOutput);
    },
  );
});

describe('the Claude Code install', () => {
  itParam('runs the installer it downloaded on ${value}', ['darwin', 'linux'] as const, (platform) => {
    const binDirectory = createTemporaryDirectory('devaim-install-');
    fs.writeFileSync(path.join(binDirectory, 'curl'), '#!/bin/sh\necho \'echo "Claude Code successfully installed!"\'\n', { mode: 0o755 });
    const { command, args } = buildClaudeInstallCommand(platform, 'https://claude.ai/install.sh');

    const result = spawnSync(`/bin/${command}`, args, { env: { PATH: `${binDirectory}:/bin` }, encoding: 'utf8' });

    assert.deepEqual({ status: result.status, stdout: result.stdout }, { status: 0, stdout: 'Claude Code successfully installed!\n' });
  });

  it('fails instead of reporting success when the download fails', () => {
    const binDirectory = createTemporaryDirectory('devaim-install-');
    fs.writeFileSync(path.join(binDirectory, 'curl'), '#!/bin/sh\nexit 22\n', { mode: 0o755 });
    const { command, args } = buildClaudeInstallCommand('darwin', 'https://claude.ai/install.sh');

    const result = spawnSync(`/bin/${command}`, args, { env: { PATH: `${binDirectory}:/bin` }, encoding: 'utf8' });

    assert.notEqual(result.status, 0);
  });
});
