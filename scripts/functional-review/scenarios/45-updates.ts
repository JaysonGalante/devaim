import fs from 'node:fs';
import path from 'node:path';
import { type DevaimSession, countShownNotifications, launchDevaim, listOpenedPaths } from '#e2e-support/launch-devaim.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import { FAKE_INSTALLER_SIZE, NEWER_VERSION, RUNNING_VERSION } from '#test-support/fake-release.ts';
import type { ReviewScenario } from '../review-kit.ts';

const INSTALLER_NAME = `devaim-${NEWER_VERSION}-arm64.dmg`;
const OLDER_INSTALLER = path.join('0.0.9', 'devaim-0.0.9-arm64.dmg');
const SLOW_OPEN_MS = 2000;
const GH_SIGN_IN_HINT = 'The check needs the GitHub CLI, signed in. See Settings → Accounts.';
const NO_ACCESS_HINT = 'Your GitHub account cannot read JaysonGalante/devaim. Ask for access, or sign in with another account.';

export const scenario: ReviewScenario = {
  issue: 45,
  title: 'Tell the user when a new release is out and install it',
  setup: [
    `devaim ${RUNNING_VERSION} starts on demo data. The \`gh\` test double answers that the latest release of \`JaysonGalante/devaim\` is ${NEWER_VERSION}, with notes, a DMG, an AppImage and a \`.deb\`.`,
    'The review changes the answers of the `gh` test double between cases through the environment of the main process: another version, a wrong asset size, a signed-out `gh`, an account with no access, or no `gh` on the `PATH`.',
    'The `gh` test double writes the installers as sparse files of the size of the release assets, 206 MB.',
    '`shell.openPath` and `shell.showItemInFolder` are recorded instead of opening the installer, and the macOS notifications are recorded instead of shown.',
    'The later checks are not waited for: the review checks the check at start. devaim checks again every hour once the last answer is a day old, and when the computer wakes up, as the integration tests show with a fake clock.',
  ],
  notes: [],
  launch: { environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION } },
  accessibility: { label: 'Settings → About with a new release', open: openAboutWithNewRelease, selector: '.settings-section' },
  cases: [
    {
      name: 'devaim checks the latest release at start',
      steps: 'Start devaim, then open the bell.',
      expected: `A macOS notification **devaim ${NEWER_VERSION} is out** shows, and the bell has 1 unread notification with the same title.`,
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('button', { name: 'Notifications (unread: 1)' }).click();
        await devaim.page.getByRole('button', { name: new RegExp(`^Unread: devaim ${NEWER_VERSION} is out`) }).waitFor();
        const desktopTitles = await devaim.app.evaluate(() =>
          (globalThis as unknown as { shownNotifications: Electron.Notification[] }).shownNotifications.map(({ title }) => title),
        );
        if (desktopTitles.join('|') !== `devaim ${NEWER_VERSION} is out`) throw new Error(`The macOS notifications are ${desktopTitles}.`);
        await capture('1-new-release-notification', devaim.page.getByRole('dialog', { name: 'Notifications' }));
      },
    },
    {
      name: 'The notification opens Settings → About, with the version and the notes',
      steps: `Click **devaim ${NEWER_VERSION} is out** in the bell.`,
      expected: `**Settings → About** opens. It reads **You use devaim ${RUNNING_VERSION}.** and **devaim ${NEWER_VERSION} is out.**, with the notes of the release rendered as Markdown, their headings one level below the **Updates** card, then **Download and install** and **See the release on GitHub**.`,
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('button', { name: new RegExp(`^Unread: devaim ${NEWER_VERSION} is out`) }).click();
        const section = devaim.page.locator('.settings-section:visible');
        await section.getByRole('heading', { name: 'About', level: 2 }).waitFor();
        await section.getByText(`You use devaim ${RUNNING_VERSION}.`).waitFor();
        await section.getByText(`devaim ${NEWER_VERSION} is out.`).waitFor();
        await section.locator('.update-notes').getByRole('heading', { name: 'Added', level: 4 }).waitFor();
        await section.locator('.update-notes li').first().waitFor();
        await section.getByRole('button', { name: 'See the release on GitHub' }).waitFor();
        await capture('2-about-new-release');
      },
    },
    {
      name: 'Download and install downloads the DMG, checks its size and opens it',
      steps: `An installer of 0.0.9 waits in the download folder. Tab from **Check now** to **Download and install** and press Enter. Opening the file is slowed down by ${SLOW_OPEN_MS / 1000} seconds, to see the progress.`,
      expected: `The button is disabled and **Downloading 206 MB…** shows, while the focus stays on the button. Then **Install it, then restart devaim.** shows. devaim opened \`updates/${NEWER_VERSION}/${INSTALLER_NAME}\` in the user data folder, with the size of the release asset, and deleted the folder of 0.0.9.`,
      isIssueTest: true,
      async run({ devaim, capture }) {
        const downloadDirectory = path.join(devaim.rootPath, 'user-data', 'updates');
        fs.mkdirSync(path.join(downloadDirectory, path.dirname(OLDER_INSTALLER)), { recursive: true });
        fs.writeFileSync(path.join(downloadDirectory, OLDER_INSTALLER), 'older installer');
        await slowDownOpening(devaim);
        const downloadButton = devaim.page.getByRole('button', { name: 'Download and install' });
        await devaim.page.getByRole('button', { name: 'Check now' }).focus();
        await devaim.page.keyboard.press('Tab');
        await devaim.page.keyboard.press('Enter');
        await devaim.page.getByText('Downloading 206 MB…').waitFor();
        if ((await downloadButton.getAttribute('aria-disabled')) !== 'true')
          throw new Error('Download and install is enabled during the download.');
        await capture('3-downloading', devaim.page.locator('.settings-section:visible .card').last());
        await devaim.page.getByText('Install it, then restart devaim.').waitFor();
        if (!(await downloadButton.evaluate((button) => button === document.activeElement))) throw new Error('The focus left the button.');
        const installerPath = path.join(downloadDirectory, NEWER_VERSION, INSTALLER_NAME);
        const openedPaths = await listOpenedPaths(devaim.app);
        if (openedPaths.join('|') !== installerPath) throw new Error(`devaim opened ${openedPaths.join(', ') || 'nothing'}.`);
        if (fs.statSync(installerPath).size !== FAKE_INSTALLER_SIZE) throw new Error('The installer does not have the size of the asset.');
        const versionFolders = fs.readdirSync(downloadDirectory);
        if (versionFolders.join('|') !== NEWER_VERSION) throw new Error(`The download folder holds ${versionFolders.join(', ')}.`);
        await capture('4-install-it', devaim.page.locator('.settings-section:visible .card').last());
      },
    },
    {
      name: 'An installer of the wrong size is not opened',
      steps: 'The release now announces a size one byte larger than the file. Click **Check now**, then **Download and install**.',
      expected: `**The download of ${INSTALLER_NAME} is incomplete. Try again.** shows in red next to the button, and devaim opens nothing.`,
      isIssueTest: true,
      async run({ devaim, capture }) {
        await setMainEnvironment(devaim, { DEVAIM_FAKE_RELEASE_ASSET_SIZE: String(FAKE_INSTALLER_SIZE + 1) });
        await checkNow(devaim, `devaim ${NEWER_VERSION} is out.`);
        await devaim.page.getByRole('button', { name: 'Download and install' }).click();
        const error = devaim.page.locator('.update-release .form-error');
        await error.getByText(`The download of ${INSTALLER_NAME} is incomplete. Try again.`).waitFor();
        const openedPaths = await listOpenedPaths(devaim.app);
        if (openedPaths.length !== 1) throw new Error(`devaim opened ${openedPaths.length} files.`);
        await capture('5-wrong-size', devaim.page.locator('.settings-section:visible .card').last());
        await setMainEnvironment(devaim, { DEVAIM_FAKE_RELEASE_ASSET_SIZE: null });
      },
    },
    {
      name: 'devaim does not replace itself or restart',
      steps: 'Look at the app after the download.',
      expected: `devaim still runs ${RUNNING_VERSION}: it only opened the installer, and asks the user to install it and restart.`,
      isIssueTest: true,
      async run({ devaim }) {
        if (devaim.app.process().exitCode !== null) throw new Error('devaim quit.');
        await devaim.page.getByText(`You use devaim ${RUNNING_VERSION}.`).waitFor();
        const appVersion = await devaim.app.evaluate(({ app }) => app.getVersion());
        if (appVersion !== RUNNING_VERSION) throw new Error(`devaim runs ${appVersion}.`);
      },
    },
    {
      name: 'Check now says devaim is up to date',
      steps: `The latest release is now ${RUNNING_VERSION}. Click **Check now**.`,
      expected: `**You use devaim ${RUNNING_VERSION}.**, then **devaim is up to date.** and **Checked just now**. The notes and **Download and install** are gone.`,
      isIssueTest: true,
      async run({ devaim, capture }) {
        await setMainEnvironment(devaim, { DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION });
        await checkNow(devaim, 'devaim is up to date.');
        await devaim.page.getByText('Checked just now').waitFor();
        if (await devaim.page.getByRole('button', { name: 'Download and install' }).isVisible()) throw new Error('Download is offered.');
        await capture('6-up-to-date');
      },
    },
    {
      name: 'A signed-out gh gives a plain hint, with no error',
      steps: 'Sign `gh` out, then click **Check now**.',
      expected: `**${GH_SIGN_IN_HINT}** shows in the normal text color, not as an error, and no notification is added.`,
      isIssueTest: true,
      async run({ devaim, capture }) {
        const countBefore = countStoredNotifications(devaim);
        await setMainEnvironment(devaim, { DEVAIM_FAKE_GH_SIGNED_OUT: '1' });
        await checkNow(devaim, GH_SIGN_IN_HINT);
        await expectHintNotError(devaim);
        if (countStoredNotifications(devaim) !== countBefore) throw new Error('A notification was added.');
        await capture('7-gh-signed-out', devaim.page.locator('.settings-section:visible .card').last());
        await setMainEnvironment(devaim, { DEVAIM_FAKE_GH_SIGNED_OUT: null });
      },
    },
    {
      name: 'A missing gh gives the same hint',
      steps: 'Remove `gh` from the `PATH` of devaim, then click **Check now**.',
      expected: `**${GH_SIGN_IN_HINT}** shows, not as an error.`,
      isIssueTest: true,
      async run({ devaim }) {
        const originalPath = await devaim.app.evaluate(() => process.env.PATH ?? '');
        await setMainEnvironment(devaim, { PATH: '/usr/bin:/bin' });
        try {
          await checkNow(devaim, GH_SIGN_IN_HINT);
          await expectHintNotError(devaim);
        } finally {
          await setMainEnvironment(devaim, { PATH: originalPath });
        }
      },
    },
    {
      name: 'An account that cannot read the repository gets its own hint',
      steps: 'The account of `gh` cannot see `JaysonGalante/devaim`, so GitHub answers 404. Click **Check now**.',
      expected: `**${NO_ACCESS_HINT}** shows, not as an error, and no notification is added.`,
      async run({ devaim, capture }) {
        const countBefore = countStoredNotifications(devaim);
        await setMainEnvironment(devaim, { DEVAIM_FAKE_GH_NO_ACCESS: '1' });
        try {
          await checkNow(devaim, NO_ACCESS_HINT);
          await expectHintNotError(devaim);
          if (countStoredNotifications(devaim) !== countBefore) throw new Error('A notification was added.');
          await capture('8-no-access', devaim.page.locator('.settings-section:visible .card').last());
        } finally {
          await setMainEnvironment(devaim, { DEVAIM_FAKE_GH_NO_ACCESS: null });
        }
      },
    },
    {
      name: 'The switch turns the automatic check off',
      steps: `Turn off **Check for updates automatically**. Start a second devaim with the same choice, while ${NEWER_VERSION} is out.`,
      expected:
        'The choice is saved. The second devaim sends no notification at start, its bell has no unread notification, and **Settings → About** says **devaim has not checked for updates yet.**',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('switch', { name: 'Check for updates automatically' }).click();
        const settings = JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as {
          isUpdateCheckAutomatic?: boolean;
        };
        if (settings.isUpdateCheckAutomatic !== false) throw new Error('The choice is not saved.');
        const secondDevaim = await launchDevaim({
          settings: { isUpdateCheckAutomatic: false },
          environment: { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION },
        });
        try {
          await openSettingsSection(secondDevaim, 'About');
          await secondDevaim.page.getByText('devaim has not checked for updates yet.').waitFor();
          await secondDevaim.page.waitForTimeout(1000);
          const bellLabel = await secondDevaim.page
            .getByRole('complementary')
            .getByRole('button', { name: /^Notifications/ })
            .getAttribute('aria-label');
          if (bellLabel !== 'Notifications') throw new Error(`The bell reads ${bellLabel}.`);
          if ((await countShownNotifications(secondDevaim.app)) !== 0) throw new Error('A macOS notification was shown.');
          if (await secondDevaim.page.getByRole('switch', { name: 'Check for updates automatically' }).isChecked()) {
            throw new Error('The switch is on.');
          }
          await capture('9-automatic-check-off', secondDevaim.page.locator('.settings-section:visible'));
        } finally {
          await secondDevaim.close();
        }
      },
    },
    {
      name: 'Settings → Notifications has a switch for the new releases',
      steps: 'Open **Settings → Notifications**.',
      expected: '**New release** shows after **Errors**, turned on, with **When the automatic check finds a new version of devaim.**',
      async run({ devaim, capture }) {
        await openSettingsSection(devaim, 'Notifications');
        const releaseSwitch = devaim.page.getByRole('switch', { name: 'New release' });
        if (!(await releaseSwitch.isChecked())) throw new Error('New release is off.');
        await devaim.page.getByText('When the automatic check finds a new version of devaim.').waitFor();
        const labels = await devaim.page.locator('.settings-section:visible .connector-name').allInnerTexts();
        if (labels.at(-1) !== 'New release' || labels.at(-2) !== 'Errors') throw new Error(`The switches are ${labels.join(', ')}.`);
        await capture('10-notification-switch', devaim.page.locator('.settings-section:visible'));
      },
    },
  ],
};

async function openAboutWithNewRelease(devaim: DevaimSession): Promise<void> {
  await setMainEnvironment(devaim, { DEVAIM_FAKE_RELEASE_VERSION: NEWER_VERSION });
  await openSettingsSection(devaim, 'About');
  await checkNow(devaim, `devaim ${NEWER_VERSION} is out.`);
}

async function checkNow(devaim: DevaimSession, expectedSummary: string): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Check now' }).click();
  await devaim.page.locator('.status-strong').getByText(expectedSummary, { exact: true }).waitFor();
}

async function expectHintNotError(devaim: DevaimSession): Promise<void> {
  if (await devaim.page.locator('.status-strong.form-error').isVisible()) throw new Error('The hint shows as an error.');
}

async function setMainEnvironment(devaim: DevaimSession, variables: Record<string, string | null>): Promise<void> {
  await devaim.app.evaluate((_electron, changes) => {
    for (const [name, value] of Object.entries(changes)) {
      if (value === null) delete process.env[name];
      else process.env[name] = value;
    }
  }, variables);
}

async function slowDownOpening(devaim: DevaimSession): Promise<void> {
  await devaim.app.evaluate(({ shell }, delayMs) => {
    const { openedPaths } = globalThis as unknown as { openedPaths: string[] };
    shell.openPath = async (filePath: string) => {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      openedPaths.push(filePath);
      return '';
    };
  }, SLOW_OPEN_MS);
}

function countStoredNotifications(devaim: DevaimSession): number {
  const filePath = path.join(devaim.rootPath, 'user-data', 'notifications.json');
  return fs.existsSync(filePath) ? (JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown[]).length : 0;
}
