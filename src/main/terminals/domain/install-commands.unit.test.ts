import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildInstallCommand } from './install-commands.ts';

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
