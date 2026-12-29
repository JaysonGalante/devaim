import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { FAKE_INSTALLER_SIZE, NEWER_VERSION, RUNNING_VERSION } from '#test-support/fake-release.ts';
import { type DevaimSession, countShownNotifications, launchDevaim, listOpenedPaths, listOpenedUrls } from './support/launch-devaim.ts';
import { countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const INSTALLER_NAME = process.platform === 'linux' ? `devaim_${NEWER_VERSION}_amd64.deb` : `devaim-${NEWER_VERSION}-arm64.dmg`;

describe('updates', () => {
  it('notifies a newer release at start, and opens Settings → About from the notification', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION } });
    after(() => devaim.close());

    await devaim.page.getByRole('button', { name: 'Notifications (unread: 1)' }).click();
    await devaim.page.getByRole('button', { name: new RegExp(`^Unread: devaim ${NEWER_VERSION} is out`) }).click();

    await devaim.page.getByRole('heading', { name: 'About', level: 2 }).waitFor();
    await devaim.page.getByText(`devaim ${NEWER_VERSION} is out.`).waitFor();
  });

  it('shows the notes of a newer release in Settings → About, and opens its installer', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');
    await devaim.page.getByText(`You use devaim ${RUNNING_VERSION}.`).waitFor();
    await devaim.page.getByText(`devaim ${NEWER_VERSION} is out.`).waitFor();
    await devaim.page.getByText('The bell counts only the notifications you have not read.').waitFor();

    await devaim.page.getByRole('button', { name: 'Download and install' }).click();

    await devaim.page.getByText('Install it, then restart devaim.').waitFor();
    const openedPaths = await listOpenedPaths(devaim.app);
    assert.deepEqual(
      openedPaths.map((openedPath) => path.basename(openedPath)),
      [INSTALLER_NAME],
    );
  });

  it('keeps the keyboard focus on Download and install until the installer opens', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');
    await devaim.page.getByText(`devaim ${NEWER_VERSION} is out.`).waitFor();
    await devaim.page.getByRole('link', { name: 'full changelog' }).focus();
    await devaim.page.keyboard.press('Tab');
    assert.equal(await readFocusedText(devaim), 'Download and install');

    await devaim.page.keyboard.press('Enter');

    await devaim.page.getByRole('status').filter({ hasText: 'Install it, then restart devaim.' }).waitFor();
    assert.equal(await readFocusedText(devaim), 'Download and install');
  });

  it('keeps the keyboard focus on Check now while it checks, and ignores a second press', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');
    await devaim.page.getByText('devaim is up to date.').waitFor();
    const countChecks = await countMainProcessCalls(devaim.app, 'checkForUpdate');
    const release = await holdMainProcessCalls(devaim.app, 'checkForUpdate');
    const checkNow = devaim.page.getByRole('button', { name: 'Check now' });
    await checkNow.focus();

    await devaim.page.keyboard.press('Enter');
    await devaim.page.getByText('Checking for updates…').waitFor();
    await devaim.page.keyboard.press('Enter');
    const isFocusedWhileChecking = await waitForFocus(checkNow);
    await release();
    await devaim.page.getByText('devaim is up to date.').waitFor();

    assert.deepEqual(
      { isFocusedWhileChecking, isFocusedOnceChecked: await waitForFocus(checkNow), checks: await countChecks() },
      { isFocusedWhileChecking: true, isFocusedOnceChecked: true, checks: 1 },
    );
  });

  it('shows the size of the installer and a disabled button while it downloads', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION } });
    after(() => devaim.close());
    await holdInstallerOpening(devaim);
    await openSettingsSection(devaim, 'About');
    const downloadButton = devaim.page.getByRole('button', { name: 'Download and install' });

    await downloadButton.click();

    await devaim.page.getByText('Downloading 206 MB…').waitFor();
    assert.equal(await downloadButton.getAttribute('aria-disabled'), 'true');
    await devaim.app.evaluate(() => (globalThis as unknown as { openInstaller(): void }).openInstaller());
    await devaim.page.getByText('Install it, then restart devaim.').waitFor();
  });

  it('says devaim is up to date when the latest release is the running version', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');

    await devaim.page.getByRole('button', { name: 'Check now' }).click();

    await devaim.page.getByText('devaim is up to date.').waitFor();
    await devaim.page.getByText('Checked just now').waitFor();
  });

  it('opens the page of the release and the links of its notes in the browser', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');

    await devaim.page.getByRole('button', { name: 'See the release on GitHub' }).click();
    await devaim.page.getByRole('link', { name: 'full changelog' }).click();

    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length === 2);
    assert.deepEqual(await listOpenedUrls(devaim.app), [
      `https://github.com/JaysonGalante/devaim/releases/tag/v${NEWER_VERSION}`,
      'https://github.com/JaysonGalante/devaim/blob/main/CHANGELOG.md',
    ]);
  });

  it('says why the installer could not be downloaded, and lets the user try again', async () => {
    const devaim = await launchDevaim({
      environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION, DEVAIM_FAKE_RELEASE_ASSET_SIZE: String(FAKE_INSTALLER_SIZE + 1) },
    });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');
    const downloadButton = devaim.page.getByRole('button', { name: 'Download and install' });

    await downloadButton.click();

    await devaim.page
      .getByRole('status')
      .filter({ hasText: `The download of ${INSTALLER_NAME} is incomplete. Try again.` })
      .waitFor();
    assert.notEqual(await downloadButton.getAttribute('aria-disabled'), 'true');
    assert.deepEqual(await listOpenedPaths(devaim.app), []);
  });

  it('saves the automatic check switch in the settings, and shows it when About opens again', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');
    const shown = await findAutomaticCheckSwitch(devaim).isChecked();

    await findAutomaticCheckSwitch(devaim).click();
    await waitUntil(() => readStoredSettings(devaim).isUpdateCheckAutomatic === false);
    await openSettingsSection(devaim, 'Appearance');
    await openSettingsSection(devaim, 'About');

    assert.deepEqual({ shown, shownAgain: await findAutomaticCheckSwitch(devaim).isChecked() }, { shown: true, shownAgain: false });
  });

  it('turns the automatic check switch back when the settings cannot be saved, and says why under it', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');
    const userDataPath = path.join(devaim.rootPath, 'user-data');
    fs.chmodSync(userDataPath, 0o555);
    try {
      await findAutomaticCheckSwitch(devaim).click();

      await devaim.page.getByRole('status').filter({ hasText: 'EACCES' }).waitFor();
      assert.equal(await findAutomaticCheckSwitch(devaim).isChecked(), true);
    } finally {
      fs.chmodSync(userDataPath, 0o755);
    }
  });

  it('says when the GitHub account cannot read the releases, with no notification', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_GH_NO_ACCESS: '1' } });
    after(() => devaim.close());

    await openSettingsSection(devaim, 'About');

    await devaim.page
      .getByText('Your GitHub account cannot read JaysonGalante/devaim. Ask for access, or sign in with another account.')
      .waitFor();
    assert.equal(
      await devaim.page.getByRole('complementary').getByRole('button', { name: 'Notifications', exact: true }).isVisible(),
      true,
    );
  });

  it('sends no notification at start when the automatic check is off', async () => {
    const devaim = await launchDevaim({
      settings: { isUpdateCheckAutomatic: false },
      environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION },
    });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');
    await devaim.page.getByText('devaim has not checked for updates yet.').waitFor();

    await devaim.page.getByRole('button', { name: 'Check now' }).click();

    await devaim.page.getByText(`devaim ${NEWER_VERSION} is out.`).waitFor();
    assert.equal(
      await devaim.page.getByRole('complementary').getByRole('button', { name: 'Notifications', exact: true }).isVisible(),
      true,
    );
    assert.equal(await countShownNotifications(devaim.app), 0);
  });

  it('reads the state of the updates again each time About is shown', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');
    await devaim.page.getByText('devaim is up to date.').waitFor();
    const countReads = await countMainProcessCalls(devaim.app, 'fetchUpdateState');

    const readsPerShow: number[] = [];
    for (let show = 1; show <= 2; show += 1) {
      await showSettingsSection(devaim, 'Appearance');
      await showSettingsSection(devaim, 'About');
      await waitUntil(async () => (await countReads()) >= show);
      readsPerShow.push(await countReads());
    }

    assert.deepEqual(readsPerShow, [1, 2]);
  });

  it('opens THIRD-PARTY-LICENSES.txt from Settings → About', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'About');

    await devaim.page.getByRole('button', { name: 'Open third-party licenses' }).click();

    await waitUntil(async () => (await listOpenedPaths(devaim.app)).length === 1);
    const openedPaths = await listOpenedPaths(devaim.app);
    assert.deepEqual(
      openedPaths.map((openedPath) => path.basename(openedPath)),
      ['THIRD-PARTY-LICENSES.txt'],
    );
  });
});

// The switch is named by its label alone: its hint describes it.
function findAutomaticCheckSwitch(devaim: DevaimSession) {
  return devaim.page.getByRole('switch', { name: 'Check for updates automatically', exact: true });
}

function readStoredSettings(devaim: DevaimSession): { isUpdateCheckAutomatic?: boolean } {
  return JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as {
    isUpdateCheckAutomatic?: boolean;
  };
}

function readFocusedText(devaim: DevaimSession): Promise<string | undefined> {
  return devaim.page.evaluate(() => document.activeElement?.textContent ?? undefined);
}

async function holdInstallerOpening(devaim: DevaimSession): Promise<void> {
  await devaim.app.evaluate(({ shell }) => {
    const opening = new Promise<void>((resolve) => Object.assign(globalThis, { openInstaller: resolve }));
    shell.openPath = async () => {
      await opening;
      return '';
    };
  });
}
