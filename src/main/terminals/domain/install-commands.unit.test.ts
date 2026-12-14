import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildClaudeInstallCommand, buildInstallCommand } from './install-commands.ts';

describe('buildInstallCommand', () => {
  itParam(
    'installs ${value.kind} on ${value.platform} with ${value.expected.command}',
    [
      { kind: 'gcloud-install', platform: 'darwin', expected: { command: 'brew', args: ['install', '--cask', 'gcloud-cli'] } },
      { kind: 'ollama-install', platform: 'darwin', expected: { command: 'brew', args: ['install', 'ollama'] } },
      {
        kind: 'gcloud-install',
        platform: 'linux',
        expected: { command: 'sudo', args: ['snap', 'install', 'google-cloud-cli', '--classic'] },
      },
    ] as const,
    ({ kind, platform, expected }) => {
      const command = buildInstallCommand(kind, platform);

      assert.deepEqual(command, expected);
    },
  );
});

describe('buildClaudeInstallCommand', () => {
  itParam(
    'runs the native installer of Anthropic on ${value.platform}',
    [
      {
        platform: 'darwin',
        expected: {
          command: 'bash',
          args: ['-c', `script=$(curl -fsSL 'https://claude.ai/install.sh') && printf "%s" "$script" | bash`],
        },
      },
      {
        platform: 'linux',
        expected: {
          command: 'bash',
          args: [
            '-c',
            `command -v curl > /dev/null || { echo "Install curl first: sudo apt install curl"; exit 1; }; script=$(curl -fsSL 'https://claude.ai/install.sh') && printf "%s" "$script" | bash`,
          ],
        },
      },
    ] as const,
    ({ platform, expected }) => {
      const command = buildClaudeInstallCommand(platform, 'https://claude.ai/install.sh');

      assert.deepEqual(command, expected);
    },
  );
});
