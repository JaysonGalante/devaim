import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildOpencodeBinaryPath } from './opencode-binary-path.ts';

const APP_DIRECTORY = '/Applications/devaim.app/Contents/Resources/app.asar.unpacked';

describe('buildOpencodeBinaryPath', () => {
  itParam(
    'runs the OpenCode 2 binary of ${value.platform} ${value.arch}',
    [
      {
        platform: 'darwin',
        arch: 'arm64',
        expected: `${APP_DIRECTORY}/node_modules/@opencode/cli-darwin-arm64/bin/opencode`,
      },
      {
        platform: 'linux',
        arch: 'x64',
        expected: `${APP_DIRECTORY}/node_modules/@opencode/cli-linux-x64/bin/opencode`,
      },
      {
        platform: 'win32',
        arch: 'x64',
        expected: `${APP_DIRECTORY}/node_modules/@opencode/cli-windows-x64/bin/opencode.exe`,
      },
    ] as const,
    ({ platform, arch, expected }) => {
      const binaryPath = buildOpencodeBinaryPath({ appDirectory: APP_DIRECTORY, platform, arch });

      assert.equal(binaryPath, expected);
    },
  );
});
