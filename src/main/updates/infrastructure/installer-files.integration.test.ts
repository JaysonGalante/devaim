import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createInstallerFiles } from './installer-files.ts';

function setUpInstallerFiles({ openError = '', runningAppImage = null as string | null } = {}) {
  const directory = path.join(createTemporaryDirectory(), 'updates');
  const openedPaths: string[] = [];
  const shownPaths: string[] = [];
  const installerFiles = createInstallerFiles({
    directory: () => directory,
    shell: {
      async openPath(filePath) {
        openedPaths.push(filePath);
        return openError;
      },
      showItemInFolder: (filePath) => shownPaths.push(filePath),
    },
    runningAppImagePath: runningAppImage && path.join(directory, runningAppImage),
  });
  return { directory, openedPaths, shownPaths, installerFiles };
}

function writeInstaller(directory: string, relativePath: string): string {
  const filePath = path.join(directory, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, 'installer');
  return filePath;
}

describe('createInstallerFiles', () => {
  it('gives each version its own folder', () => {
    const { directory, installerFiles } = setUpInstallerFiles();

    const versionDirectory = installerFiles.createVersionDirectory('0.3.0');

    assert.equal(versionDirectory, path.join(directory, '0.3.0'));
    assert.equal(fs.statSync(versionDirectory).isDirectory(), true);
  });

  it('deletes the folders of the other versions', () => {
    const { directory, installerFiles } = setUpInstallerFiles();
    writeInstaller(directory, '0.1.0/devaim-0.1.0-arm64.dmg');
    writeInstaller(directory, '0.2.0/devaim-0.2.0-arm64.dmg');
    writeInstaller(directory, '0.3.0/devaim-0.3.0-arm64.dmg');

    installerFiles.deleteOtherVersions('0.3.0');

    assert.deepEqual(fs.readdirSync(directory), ['0.3.0']);
  });

  it('keeps the AppImage devaim runs from', () => {
    const { directory, installerFiles } = setUpInstallerFiles({ runningAppImage: '0.2.0/devaim-0.2.0-x86_64.AppImage' });
    writeInstaller(directory, '0.1.0/devaim-0.1.0-x86_64.AppImage');
    writeInstaller(directory, '0.2.0/devaim-0.2.0-x86_64.AppImage');
    writeInstaller(directory, '0.3.0/devaim-0.3.0-x86_64.AppImage');

    installerFiles.deleteOtherVersions('0.3.0');

    assert.deepEqual(fs.readdirSync(directory).sort(), ['0.2.0', '0.3.0']);
  });

  it('opens an installer with the system', async () => {
    const { directory, installerFiles, openedPaths } = setUpInstallerFiles();
    const installerPath = writeInstaller(directory, '0.3.0/devaim-0.3.0-arm64.dmg');

    await installerFiles.open(installerPath);

    assert.deepEqual(openedPaths, [installerPath]);
  });

  it('turns an installer the system cannot open into an error the user can read', async () => {
    const { directory, installerFiles } = setUpInstallerFiles({ openError: 'No application can open it.' });
    const installerPath = writeInstaller(directory, '0.3.0/devaim-0.3.0-arm64.dmg');

    const act = () => installerFiles.open(installerPath);

    await assert.rejects(
      act,
      (error: unknown) => error instanceof UserFacingError && error.text.params.message === 'No application can open it.',
    );
  });

  it('makes an AppImage executable and shows it in its folder', () => {
    const { directory, installerFiles, shownPaths } = setUpInstallerFiles();
    const appImagePath = writeInstaller(directory, '0.3.0/devaim-0.3.0-x86_64.AppImage');

    installerFiles.showExecutableInFolder(appImagePath);

    assert.equal(fs.statSync(appImagePath).mode & 0o777, 0o755);
    assert.deepEqual(shownPaths, [appImagePath]);
  });
});
