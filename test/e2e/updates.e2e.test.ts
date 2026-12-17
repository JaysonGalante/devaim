import assert from 'node:assert/strict';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { NEWER_VERSION, RUNNING_VERSION } from '#test-support/fake-release.ts';
import { type DevaimSession, countShownNotifications, launchDevaim, listOpenedPaths } from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';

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
    await devaim.page.getByRole('button', { name: 'Check now' }).focus();
    await devaim.page.keyboard.press('Tab');
    assert.equal(await readFocusedText(devaim), 'Download and install');

    await devaim.page.keyboard.press('Enter');

    await devaim.page.getByRole('status').filter({ hasText: 'Install it, then restart devaim.' }).waitFor();
    assert.equal(await readFocusedText(devaim), 'Download and install');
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
});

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
