import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import type { AppNotification } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { FAKE_INSTALLER_SIZE, useFakeGhVariables } from '#test-support/fake-release.ts';
import { createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { InstallTarget } from '../domain/installer.ts';
import { createInstallerFiles } from '../infrastructure/installer-files.ts';
import { createUpdateCheckStore } from '../infrastructure/update-check-store.ts';
import { checkForUpdate } from './check-for-update.ts';
import { downloadUpdate } from './download-update.ts';

useFakeBinaries();

const NEWER_VERSION = '0.3.0';
const MAC_TARGET: InstallTarget = { platform: 'darwin', isAppImage: false };

async function setUpDownload({ installTarget = MAC_TARGET, assetSize = '' } = {}) {
  useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION, ...(assetSize && { DEVAIM_FAKE_RELEASE_ASSET_SIZE: assetSize }) });
  const directory = createTemporaryDirectory();
  const downloadDirectory = path.join(directory, 'updates');
  const openedPaths: string[] = [];
  const shownPaths: string[] = [];
  const dependencies = {
    settings: createTestSettings(directory),
    notifications: createTestCollection<AppNotification>(directory, 'notification'),
    desktopNotifier: { isWindowFocused: () => false, show: () => {} },
    releases: createGithubCli(),
    updateChecks: createUpdateCheckStore({ filePath: () => path.join(directory, 'update-check.json') }),
    currentVersion: '0.2.0',
    now: () => new Date(),
    notify: () => {},
    installTarget,
    installerFiles: createInstallerFiles({
      directory: () => downloadDirectory,
      shell: {
        async openPath(filePath: string) {
          openedPaths.push(filePath);
          return '';
        },
        showItemInFolder: (filePath: string) => shownPaths.push(filePath),
      },
      runningAppImagePath: null,
    }),
  };
  await checkForUpdate(dependencies);
  return { dependencies, downloadDirectory, openedPaths, shownPaths };
}

function writeOlderInstaller(downloadDirectory: string): string {
  const installerPath = path.join(downloadDirectory, '0.2.0', 'devaim-0.2.0-arm64.dmg');
  fs.mkdirSync(path.dirname(installerPath), { recursive: true });
  fs.writeFileSync(installerPath, 'older installer');
  return installerPath;
}

describe('downloadUpdate', () => {
  itParam(
    'downloads ${value.expectedName} ${value.label} and opens it',
    [
      { label: 'on macOS', installTarget: MAC_TARGET, expectedName: 'devaim-0.3.0-arm64.dmg' },
      { label: 'on Linux', installTarget: { platform: 'linux', isAppImage: false } as const, expectedName: 'devaim_0.3.0_amd64.deb' },
    ],
    async ({ installTarget, expectedName }) => {
      const { dependencies, downloadDirectory, openedPaths, shownPaths } = await setUpDownload({ installTarget });

      const nextStep = await downloadUpdate(dependencies);

      const installerPath = path.join(downloadDirectory, NEWER_VERSION, expectedName);
      assert.equal(fs.statSync(installerPath).size, FAKE_INSTALLER_SIZE);
      assert.deepEqual({ nextStep, openedPaths, shownPaths }, { nextStep: 'install', openedPaths: [installerPath], shownPaths: [] });
    },
  );

  it('shows the new AppImage in its folder, to replace the one devaim runs from', async () => {
    const { dependencies, downloadDirectory, openedPaths, shownPaths } = await setUpDownload({
      installTarget: { platform: 'linux', isAppImage: true },
    });

    const nextStep = await downloadUpdate(dependencies);

    const installerPath = path.join(downloadDirectory, NEWER_VERSION, 'devaim-0.3.0-x86_64.AppImage');
    assert.deepEqual(
      { nextStep, openedPaths, shownPaths },
      { nextStep: 'replace-app-image', openedPaths: [], shownPaths: [installerPath] },
    );
  });

  it('deletes the installers of the older versions once the new one has the right size', async () => {
    const { dependencies, downloadDirectory } = await setUpDownload();
    writeOlderInstaller(downloadDirectory);

    await downloadUpdate(dependencies);

    assert.deepEqual(fs.readdirSync(downloadDirectory), [NEWER_VERSION]);
  });

  it('refuses an installer whose size is not the size of the release asset, and keeps the older ones', async () => {
    const { dependencies, downloadDirectory, openedPaths } = await setUpDownload({ assetSize: String(FAKE_INSTALLER_SIZE + 1) });
    const olderInstallerPath = writeOlderInstaller(downloadDirectory);

    const act = () => downloadUpdate(dependencies);

    await assert.rejects(act, (error: unknown) => error instanceof UserFacingError && error.text.params.name === 'devaim-0.3.0-arm64.dmg');
    assert.equal(fs.existsSync(olderInstallerPath), true);
    assert.deepEqual(openedPaths, []);
  });

  it('refuses to download a release with no installer for the system', async () => {
    const { dependencies } = await setUpDownload({ installTarget: { platform: 'win32', isAppImage: false } });

    const act = () => downloadUpdate(dependencies);

    await assert.rejects(
      act,
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'This release has no installer for your system.',
    );
  });

  it('refuses to download when the last check found no newer release', async () => {
    const { dependencies } = await setUpDownload();
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.2.0' });
    await checkForUpdate(dependencies);

    const act = () => downloadUpdate(dependencies);

    await assert.rejects(act, /No newer release to download\./);
  });
});
