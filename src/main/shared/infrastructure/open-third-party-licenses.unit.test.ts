import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { THIRD_PARTY_LICENSES_FILE, findThirdPartyLicensesPath, openThirdPartyLicenses } from './open-third-party-licenses.ts';

const RESOURCES_PATH = '/opt/devaim/resources';
const APP_PATH = '/workspace/devaim';
const PACKAGED_FILE = path.join(RESOURCES_PATH, THIRD_PARTY_LICENSES_FILE);
const BUILD_FILE = path.join(APP_PATH, 'out', THIRD_PARTY_LICENSES_FILE);

describe('findThirdPartyLicensesPath', () => {
  it('prefers the packaged resources copy over the local build copy', () => {
    const found = findThirdPartyLicensesPath({ resourcesPath: RESOURCES_PATH, appPath: APP_PATH }, () => true);

    assert.equal(found, PACKAGED_FILE);
  });

  it('falls back to out/THIRD-PARTY-LICENSES.txt when no packaged copy exists', () => {
    const found = findThirdPartyLicensesPath({ resourcesPath: RESOURCES_PATH, appPath: APP_PATH }, (candidate) => candidate === BUILD_FILE);

    assert.equal(found, BUILD_FILE);
  });

  it('returns null when neither copy exists', () => {
    const found = findThirdPartyLicensesPath({ resourcesPath: RESOURCES_PATH, appPath: APP_PATH }, () => false);

    assert.equal(found, null);
  });
});

describe('openThirdPartyLicenses', () => {
  it('opens the found THIRD-PARTY-LICENSES.txt file with the system viewer', async () => {
    const opened: string[] = [];

    await openThirdPartyLicenses(
      {
        system: { fileExists: (candidate) => candidate === BUILD_FILE },
        openPath: async (target) => {
          opened.push(target);
          return '';
        },
      },
      { resourcesPath: RESOURCES_PATH, appPath: APP_PATH },
    );

    assert.deepEqual(opened, [BUILD_FILE]);
  });

  it('throws a user-facing error when THIRD-PARTY-LICENSES.txt is missing', async () => {
    await assert.rejects(
      openThirdPartyLicenses(
        { system: { fileExists: () => false }, openPath: async () => '' },
        { resourcesPath: RESOURCES_PATH, appPath: APP_PATH },
      ),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.about.licensesMissing',
    );
  });

  it('throws a user-facing error when the system cannot open the file', async () => {
    await assert.rejects(
      openThirdPartyLicenses(
        { system: { fileExists: () => true }, openPath: async () => 'No text viewer installed' },
        { resourcesPath: RESOURCES_PATH, appPath: APP_PATH },
      ),
      (error: unknown) =>
        error instanceof UserFacingError &&
        error.text.key === 'errors.about.licensesNotOpened' &&
        error.text.params?.message === 'No text viewer installed',
    );
  });
});
