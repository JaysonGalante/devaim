import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { resolveOpencodeConfigDirectory } from './opencode-config-directory.ts';

describe('resolveOpencodeConfigDirectory', () => {
  itParam(
    'gives ${value.expected} ${value.label}',
    [
      { label: 'with no variable', variables: {}, expected: '/Users/demo/.config/opencode' },
      { label: 'with an empty XDG_CONFIG_HOME', variables: { XDG_CONFIG_HOME: '' }, expected: '/Users/demo/.config/opencode' },
      { label: 'with XDG_CONFIG_HOME', variables: { XDG_CONFIG_HOME: '/home/runner/.config' }, expected: '/home/runner/.config/opencode' },
      {
        label: 'with OPENCODE_CONFIG_DIR, over XDG_CONFIG_HOME',
        variables: { XDG_CONFIG_HOME: '/home/runner/.config', OPENCODE_CONFIG_DIR: '/Users/demo/dotfiles/opencode' },
        expected: '/Users/demo/dotfiles/opencode',
      },
    ],
    ({ variables, expected }) => {
      const directory = resolveOpencodeConfigDirectory('/Users/demo', variables);

      assert.equal(directory, expected);
    },
  );
});
