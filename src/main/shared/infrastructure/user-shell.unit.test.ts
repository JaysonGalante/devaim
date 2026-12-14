import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { resolveUserShell } from './user-shell.ts';

describe('resolveUserShell', () => {
  itParam(
    'gives ${value.expected} on ${value.platform} when SHELL is ${value.shell}',
    [
      { platform: 'darwin', shell: undefined, expected: '/bin/zsh' },
      { platform: 'linux', shell: undefined, expected: '/bin/bash' },
      { platform: 'linux', shell: '/usr/bin/fish', expected: '/usr/bin/fish' },
    ] as const,
    ({ platform, shell, expected }) => {
      const userShell = resolveUserShell(platform, { SHELL: shell });

      assert.equal(userShell, expected);
    },
  );
});
