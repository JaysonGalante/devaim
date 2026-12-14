import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { isNewerVersion } from './version.ts';

describe('isNewerVersion', () => {
  itParam(
    'finds ${value.candidate} newer than ${value.current}',
    [
      { candidate: '1.0.0', current: '0.9.9' },
      { candidate: '0.2.0', current: '0.1.9' },
      { candidate: '0.1.1', current: '0.1.0' },
      { candidate: '0.10.0', current: '0.9.0' },
      { candidate: '0.2.0', current: '0.2.0-beta.1' },
      { candidate: '0.3.0-beta.1', current: '0.2.0' },
      { candidate: '0.2.0-beta.2', current: '0.2.0-beta.1' },
      { candidate: '0.2.0-beta.11', current: '0.2.0-beta.2' },
      { candidate: '0.2.0-beta', current: '0.2.0-alpha' },
      { candidate: '0.2.0-alpha.beta', current: '0.2.0-alpha.1' },
      { candidate: '0.2.0-alpha.1', current: '0.2.0-alpha' },
    ],
    ({ candidate, current }) => {
      const isNewer = isNewerVersion(candidate, current);

      assert.equal(isNewer, true);
    },
  );

  itParam(
    'does not find ${value.candidate} newer than ${value.current}',
    [
      { candidate: '0.1.0', current: '0.1.0' },
      { candidate: '0.1.0', current: '0.2.0' },
      { candidate: '0.9.0', current: '0.10.0' },
      { candidate: '0.2.0-beta.1', current: '0.2.0' },
      { candidate: '0.2.0-beta.1', current: '0.2.0-beta.2' },
      { candidate: '0.2.0-beta.1', current: '0.2.0-beta.1' },
      { candidate: '0.2.0+build.7', current: '0.2.0' },
    ],
    ({ candidate, current }) => {
      const isNewer = isNewerVersion(candidate, current);

      assert.equal(isNewer, false);
    },
  );

  it('refuses a version that does not read like 1.2.3', () => {
    const act = () => isNewerVersion('nightly', '0.1.0');

    assert.throws(act, (error: unknown) => error instanceof UserFacingError && error.text.params.version === 'nightly');
  });
});
