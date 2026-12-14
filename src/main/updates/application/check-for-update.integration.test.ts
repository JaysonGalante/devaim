import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import type { AppNotification } from '#shared/contract';
import { decodeErrorMessage } from '#shared/errors.ts';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { FAKE_INSTALLER_SIZE, FAKE_RELEASE_NOTES, useFakeGhVariables } from '#test-support/fake-release.ts';
import { createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateRelease } from '#test-support/generators/release.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { InstallTarget } from '../domain/installer.ts';
import { createUpdateCheckStore } from '../infrastructure/update-check-store.ts';
import { checkForUpdate, checkForUpdateWhenDue, fetchUpdateState, startUpdateCheck } from './check-for-update.ts';
import type { ReleaseSource } from './ports.ts';

useFakeBinaries();

const RUNNING_VERSION = '0.2.0';
const HOUR_MS = 60 * 60 * 1000;

function setUpUpdateCheck({ isUpdateCheckAutomatic = true, releases = createGithubCli() as ReleaseSource } = {}) {
  const directory = createTemporaryDirectory();
  const sentEvents: Array<{ event: string; payload: unknown }> = [];
  const shownNotifications: AppNotification[] = [];
  const updateCheckPath = path.join(directory, 'update-check.json');
  const clock = { time: new Date('2026-12-14T09:00:00.000Z') };
  return {
    sentEvents,
    shownNotifications,
    updateCheckPath,
    passHours(hours: number) {
      clock.time = new Date(clock.time.getTime() + hours * HOUR_MS);
    },
    dependencies: {
      settings: createTestSettings(directory, { isUpdateCheckAutomatic }),
      notifications: createTestCollection<AppNotification>(directory, 'notification'),
      desktopNotifier: { isWindowFocused: () => false, show: (notification: AppNotification) => shownNotifications.push(notification) },
      releases,
      updateChecks: createUpdateCheckStore({ filePath: () => updateCheckPath }),
      currentVersion: RUNNING_VERSION,
      installTarget: { platform: 'darwin', isAppImage: false } as InstallTarget,
      now: () => clock.time,
      notify: (event: string, payload: unknown) => sentEvents.push({ event, payload }),
    },
  };
}

describe('checkForUpdate', () => {
  itParam(
    'answers ${value.expectedStatus} when the latest release is ${value.label}',
    [
      { label: 'newer', version: '0.3.0', expectedStatus: 'available' },
      { label: 'the running version', version: RUNNING_VERSION, expectedStatus: 'up-to-date' },
      { label: 'older', version: '0.1.0', expectedStatus: 'up-to-date' },
    ],
    async ({ version, expectedStatus }) => {
      useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: version });
      const { dependencies } = setUpUpdateCheck();

      const { check } = await checkForUpdate(dependencies);

      assert.equal(check?.status, expectedStatus);
    },
  );

  it('reads the version, the notes, the link and the installers of a newer release', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    const { dependencies } = setUpUpdateCheck();

    const { check } = await checkForUpdate(dependencies);

    assert.deepEqual(check?.status === 'available' ? check.release : null, {
      tag: 'v0.3.0',
      version: '0.3.0',
      notes: FAKE_RELEASE_NOTES,
      url: 'https://github.com/JaysonGalante/devaim/releases/tag/v0.3.0',
      assets: [
        { name: 'devaim-0.3.0-arm64.dmg', size: FAKE_INSTALLER_SIZE },
        { name: 'devaim-0.3.0-x86_64.AppImage', size: FAKE_INSTALLER_SIZE },
        { name: 'devaim_0.3.0_amd64.deb', size: FAKE_INSTALLER_SIZE },
      ],
    });
  });

  it('keeps the installer of the system with a newer release', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    const { dependencies } = setUpUpdateCheck();

    const { check } = await checkForUpdate(dependencies);

    assert.deepEqual(check?.status === 'available' ? check.installer : null, { name: 'devaim-0.3.0-arm64.dmg', size: FAKE_INSTALLER_SIZE });
  });

  itParam(
    'says the check needs the GitHub CLI when ${value.label}',
    [
      { label: 'gh is signed out', variables: { DEVAIM_FAKE_GH_SIGNED_OUT: '1' }, isInstalled: true },
      { label: 'gh is missing', variables: {} as Record<string, string>, isInstalled: false },
    ],
    async ({ variables, isInstalled }) => {
      useFakeGhVariables(variables);
      const { dependencies } = setUpUpdateCheck({ releases: { ...createGithubCli(), isInstalled: () => isInstalled } });

      const { check } = await checkForUpdate(dependencies);

      assert.equal(check?.status, 'needs-github-cli');
    },
  );

  it('says the account cannot read the repository when GitHub does not find its releases', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_GH_NO_ACCESS: '1' });
    const { dependencies } = setUpUpdateCheck();

    const { check } = await checkForUpdate(dependencies);

    assert.deepEqual(check?.status === 'no-access' ? check.repo : null, 'JaysonGalante/devaim');
  });

  it('keeps the error of a check that fails', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: 'nightly' });
    const { dependencies } = setUpUpdateCheck();

    const { check } = await checkForUpdate(dependencies);

    assert.deepEqual(check?.status === 'failed' ? decodeErrorMessage(check.errorMessage) : null, {
      key: 'The version {version} does not read like 1.2.3.',
      params: { version: 'nightly' },
    });
  });

  it('keeps the last result and sends it to the window', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION });
    const { dependencies, sentEvents } = setUpUpdateCheck();

    const state = await checkForUpdate(dependencies);

    assert.deepEqual(fetchUpdateState(dependencies), state);
    assert.deepEqual(sentEvents, [{ event: 'updateChecked', payload: state }]);
  });
});

describe('checkForUpdateWhenDue', () => {
  it('checks by default', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    const { dependencies } = setUpUpdateCheck();

    await checkForUpdateWhenDue(dependencies);

    assert.equal(fetchUpdateState(dependencies).check?.status, 'available');
  });

  it('notifies a newer release that opens Settings → About', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    const { dependencies, shownNotifications } = setUpUpdateCheck();

    await checkForUpdateWhenDue(dependencies);

    assert.deepEqual(
      shownNotifications.map(({ kind, title, target }) => ({ kind, title, target })),
      [
        {
          kind: 'update-available',
          title: { key: 'devaim {version} is out', params: { version: '0.3.0' } },
          target: { kind: 'settings', sectionId: 'about' },
        },
      ],
    );
  });

  it('notifies each version once, even after a restart', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    const { dependencies, updateCheckPath } = setUpUpdateCheck();
    await checkForUpdateWhenDue(dependencies);
    const restartedDependencies = { ...dependencies, updateChecks: createUpdateCheckStore({ filePath: () => updateCheckPath }) };

    await checkForUpdateWhenDue(restartedDependencies);

    assert.equal(dependencies.notifications.fetchAll().length, 1);
  });

  it('notifies a version newer than the one already notified', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    const { dependencies, passHours } = setUpUpdateCheck();
    await checkForUpdateWhenDue(dependencies);
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.4.0' });
    passHours(24);

    await checkForUpdateWhenDue(dependencies);

    assert.deepEqual(
      dependencies.notifications.fetchAll().map(({ title }) => title.params.version),
      ['0.4.0', '0.3.0'],
    );
  });

  it('does not notify a release that Check now already found', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    const { dependencies, passHours } = setUpUpdateCheck();
    await checkForUpdate(dependencies);
    passHours(24);

    await checkForUpdateWhenDue(dependencies);

    assert.deepEqual(dependencies.notifications.fetchAll(), []);
  });

  itParam(
    'does not notify ${value.label}',
    [
      { label: 'when devaim is up to date', version: RUNNING_VERSION, variables: {} as Record<string, string> },
      { label: 'when gh is signed out', version: '0.3.0', variables: { DEVAIM_FAKE_GH_SIGNED_OUT: '1' } },
      { label: 'when the account cannot read the repository', version: '0.3.0', variables: { DEVAIM_FAKE_GH_NO_ACCESS: '1' } },
    ],
    async ({ version, variables }) => {
      useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: version, ...variables });
      const { dependencies } = setUpUpdateCheck();

      await checkForUpdateWhenDue(dependencies);

      assert.deepEqual(dependencies.notifications.fetchAll(), []);
    },
  );

  it('does not check when the user turned the automatic check off', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    const { dependencies, sentEvents } = setUpUpdateCheck({ isUpdateCheckAutomatic: false });

    await checkForUpdateWhenDue(dependencies);

    assert.deepEqual(fetchUpdateState(dependencies), { currentVersion: RUNNING_VERSION, check: null });
    assert.deepEqual(sentEvents, []);
  });
});

describe('checkForUpdateWhenDue, over time', () => {
  itParam(
    '${value.label}',
    [
      { label: 'waits 24 hours after a check that GitHub answered', hours: 23, expectedCheckCount: 1 },
      { label: 'checks again once that answer is 24 hours old', hours: 24, expectedCheckCount: 2 },
    ],
    async ({ hours, expectedCheckCount }) => {
      useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: RUNNING_VERSION });
      const { dependencies, sentEvents, passHours } = setUpUpdateCheck();
      await checkForUpdateWhenDue(dependencies);
      passHours(hours);

      await checkForUpdateWhenDue(dependencies);

      assert.equal(sentEvents.length, expectedCheckCount);
    },
  );

  it('retries a failed check at the next tick', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: 'nightly' });
    const { dependencies, passHours } = setUpUpdateCheck();
    await checkForUpdateWhenDue(dependencies);
    useFakeGhVariables({ DEVAIM_FAKE_RELEASE_VERSION: '0.3.0' });
    passHours(1);

    await checkForUpdateWhenDue(dependencies);

    assert.equal(fetchUpdateState(dependencies).check?.status, 'available');
  });
});

describe('startUpdateCheck', () => {
  it('checks again when the computer wakes up after a day asleep', async () => {
    let wakeUp = () => {};
    const { dependencies, sentEvents, passHours } = setUpUpdateCheck({
      releases: {
        isInstalled: () => true,
        fetchLatestRelease: async () => ({ status: 'found', release: generateRelease({ version: RUNNING_VERSION }) }),
        downloadReleaseAsset: async () => ({ filePath: '', size: 0 }),
      },
    });
    clearInterval(startUpdateCheck({ ...dependencies, power: { onResume: (listener) => (wakeUp = listener) } }));
    await setImmediate();
    passHours(30);

    wakeUp();
    await setImmediate();

    assert.equal(sentEvents.length, 2);
  });
});
