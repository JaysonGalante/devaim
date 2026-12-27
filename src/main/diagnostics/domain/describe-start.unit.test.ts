import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { describeStart } from './describe-start.ts';

describe('describeStart', () => {
  itParam(
    'gives the version of devaim and the system: installed ${value.isPackaged}',
    [
      { isPackaged: true, expected: 'devaim 0.10.0 starts, on linux 7.3.9 x64, with Electron 45.7.0.' },
      { isPackaged: false, expected: 'devaim 0.10.0 starts from its source code, on linux 7.3.9 x64, with Electron 45.7.0.' },
    ],
    ({ isPackaged, expected }) => {
      const line = describeStart({
        ...{ version: '0.10.0', isPackaged, platform: 'linux' },
        ...{ systemVersion: '7.3.9', arch: 'x64', electronVersion: '45.7.0' },
      });

      assert.equal(line, expected);
    },
  );
});
