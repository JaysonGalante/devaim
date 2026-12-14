import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildUnpackedAppPath } from './unpacked-app-path.ts';

describe('buildUnpackedAppPath', () => {
  itParam(
    'gives ${value.expected} for ${value.appPath}',
    [
      {
        appPath: '/Applications/devaim.app/Contents/Resources/app.asar',
        expected: '/Applications/devaim.app/Contents/Resources/app.asar.unpacked',
      },
      { appPath: '/Users/demo/devaim', expected: '/Users/demo/devaim' },
      { appPath: '/Users/demo/app.asar-tools/devaim', expected: '/Users/demo/app.asar-tools/devaim' },
    ],
    ({ appPath, expected }) => {
      const unpackedAppPath = buildUnpackedAppPath(appPath);

      assert.equal(unpackedAppPath, expected);
    },
  );
});
