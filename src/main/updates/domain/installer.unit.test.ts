import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateRelease } from '#test-support/generators/release.ts';
import { itParam } from '#test-support/it-param.ts';
import { findInstallerAsset } from './installer.ts';

describe('findInstallerAsset', () => {
  itParam(
    'picks ${value.expectedName} ${value.label}',
    [
      { label: 'on macOS', platform: 'darwin', isAppImage: false, expectedName: 'devaim-0.2.0-arm64.dmg' },
      {
        label: 'on Linux, when devaim runs as an AppImage',
        platform: 'linux',
        isAppImage: true,
        expectedName: 'devaim-0.2.0-x86_64.AppImage',
      },
      {
        label: 'on Linux, when devaim was installed from the .deb',
        platform: 'linux',
        isAppImage: false,
        expectedName: 'devaim_0.2.0_amd64.deb',
      },
    ] as const,
    ({ platform, isAppImage, expectedName }) => {
      const { assets } = generateRelease({ version: '0.2.0' });

      const asset = findInstallerAsset(assets, { platform, isAppImage });

      assert.equal(asset?.name, expectedName);
    },
  );

  itParam(
    'finds no installer for ${value.label}',
    [
      {
        label: 'a release with no installer for the system',
        platform: 'darwin',
        assets: [{ name: 'devaim_0.2.0_amd64.deb', size: 110_000_000 }],
      },
      { label: 'a system devaim does not ship for', platform: 'win32', assets: generateRelease().assets },
    ] as const,
    ({ platform, assets }) => {
      const asset = findInstallerAsset([...assets], { platform, isAppImage: false });

      assert.equal(asset, null);
    },
  );

  it('ignores an AppImage on macOS', () => {
    const { assets } = generateRelease({ version: '0.2.0' });

    const asset = findInstallerAsset(assets, { platform: 'darwin', isAppImage: true });

    assert.equal(asset?.name, 'devaim-0.2.0-arm64.dmg');
  });
});
