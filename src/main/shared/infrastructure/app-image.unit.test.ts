import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { findOwnAppImage } from './app-image.ts';

const APPIMAGE = '/home/ann/devaim.AppImage';
const APPDIR = '/tmp/.mount_devaim1';

describe('findOwnAppImage', () => {
  itParam(
    'gives the AppImage that devaim runs from: ${value.name}',
    [
      { name: 'its own', variables: { APPIMAGE, APPDIR }, executablePath: `${APPDIR}/devaim`, expected: APPIMAGE },
      { name: 'the one of its terminal', variables: { APPIMAGE, APPDIR }, executablePath: '/opt/devaim/devaim', expected: null },
      { name: 'a folder with a longer name', variables: { APPIMAGE, APPDIR }, executablePath: `${APPDIR}2/devaim`, expected: null },
      { name: 'none', variables: {}, executablePath: '/opt/devaim/devaim', expected: null },
      { name: 'a folder alone', variables: { APPDIR }, executablePath: `${APPDIR}/devaim`, expected: null },
    ],
    ({ variables, executablePath, expected }) => {
      const appImage = findOwnAppImage(variables, executablePath);

      assert.equal(appImage, expected);
    },
  );
});
