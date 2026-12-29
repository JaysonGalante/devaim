import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import { writeSettings } from '#renderer/settings/index.ts';
import type { UpdateNextStep, UpdateState } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateRelease } from '#test-support/generators/release.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { generateAvailableCheck, generateUpdateState } from '#test-support/generators/update-state.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { readUpdateStateAgain } from './queries.ts';
import { type Updates, useUpdates } from './use-updates.ts';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const NEVER_CHECKED = generateUpdateState();
const UP_TO_DATE = generateUpdateState({ check: { status: 'up-to-date', checkedAt: '2026-12-19T09:00:00.000Z' } });
const RELEASE = generateRelease({ version: '0.7.0' });
const AVAILABLE = generateUpdateState({ check: generateAvailableCheck({ release: RELEASE }) });
const INSTALLER_SIZE = 110_000_000;
const LATER_RELEASE = generateRelease({ version: '0.8.0' });
const LATER_AVAILABLE = generateUpdateState({
  check: generateAvailableCheck({ release: LATER_RELEASE, checkedAt: '2026-12-19T11:00:00.000Z' }),
});
const NO_INSTALLER = generateUpdateState({ check: generateAvailableCheck({ release: RELEASE, installer: null }) });

// The whole seconds from NOW to a time: vi.waitFor() moves the faked clock on by a few milliseconds at each check.
function countSecondsFromNow(time: number): number {
  return Math.floor((time - NOW) / 1000);
}

async function readUpdatesIn(app: ScreenApp): Promise<Updates> {
  const updates = await app.mountComposable(useUpdates);
  await vi.waitFor(() => {
    expect(updates.state.value ?? updates.readError.value).not.toBeUndefined();
  });
  return updates;
}

// A window whose last check found RELEASE, and whose download answers when the test says so.
async function readAvailableUpdate() {
  const { call: downloadUpdate, answers } = answerWhenTold<[], UpdateNextStep>();
  const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(AVAILABLE), downloadUpdate }) });
  const updates = await readUpdatesIn(app);
  return { app, updates, downloadUpdate, answers };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useUpdates', () => {
  it('reads the state once, and gives it with when it was read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchUpdateState = vi.fn(() => Promise.resolve(UP_TO_DATE));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState }) });

    const { state, readError, readAt, isChecking, checkError, download } = await readUpdatesIn(app);

    expect({
      state: state.value,
      readError: readError.value,
      secondsToRead: countSecondsFromNow(readAt.value),
      isChecking: isChecking.value,
      checkError: checkError.value,
      download: download.value,
      reads: fetchUpdateState.mock.calls.length,
    }).toEqual({ state: UP_TO_DATE, readError: null, secondsToRead: 0, isChecking: false, checkError: null, download: null, reads: 1 });
  });

  it('gives no state and no error while the first read has not answered', async () => {
    const { call: fetchUpdateState } = answerWhenTold<[], UpdateState>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState }) });

    const { state, readError } = await app.mountComposable(useUpdates);

    expect({ state: state.value, readError: readError.value }).toEqual({ state: undefined, readError: null });
  });

  it('reads the state again each time it is marked to read again, with when it was read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchUpdateState = vi.fn<() => Promise<UpdateState>>().mockResolvedValueOnce(NEVER_CHECKED).mockResolvedValue(UP_TO_DATE);
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState }) });
    const { state, readAt } = await readUpdatesIn(app);
    vi.setSystemTime(NOW + 60_000);

    await readUpdateStateAgain(app.data.queryClient);

    expect({ state: state.value, secondsToRead: countSecondsFromNow(readAt.value), reads: fetchUpdateState.mock.calls.length }).toEqual({
      state: UP_TO_DATE,
      secondsToRead: 60,
      reads: 2,
    });
  });

  it('follows the state that each check of the main process brings, with no read', async () => {
    const fetchUpdateState = vi.fn(() => Promise.resolve(NEVER_CHECKED));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState }) });
    const { state } = await readUpdatesIn(app);

    app.devaim.emit('updateChecked', AVAILABLE);

    await vi.waitFor(() => {
      expect(state.value).toEqual(AVAILABLE);
    });
    expect(fetchUpdateState.mock.calls.length).toBe(1);
  });

  it('gives why the last read failed, with the state read before, until a read succeeds', async () => {
    const fetchUpdateState = vi
      .fn<() => Promise<UpdateState>>()
      .mockResolvedValueOnce(NEVER_CHECKED)
      .mockRejectedValueOnce(new Error('The store is locked'))
      .mockResolvedValue(UP_TO_DATE);
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState }) });
    const { state, readError } = await readUpdatesIn(app);

    await readUpdateStateAgain(app.data.queryClient);
    await vi.waitFor(() => {
      expect(readError.value).not.toBeNull();
    });
    const afterFailure = { state: state.value, readError: readError.value?.message };
    await readUpdateStateAgain(app.data.queryClient);
    await vi.waitFor(() => {
      expect(readError.value).toBeNull();
    });

    expect({ afterFailure, afterSuccess: { state: state.value, readError: readError.value } }).toEqual({
      afterFailure: { state: NEVER_CHECKED, readError: 'The store is locked' },
      afterSuccess: { state: UP_TO_DATE, readError: null },
    });
  });

  it('forgets why the last read failed when a check of the main process brings the state', async () => {
    const fetchUpdateState = vi
      .fn<() => Promise<UpdateState>>()
      .mockResolvedValueOnce(NEVER_CHECKED)
      .mockRejectedValue(new Error('The store is locked'));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState }) });
    const { state, readError } = await readUpdatesIn(app);
    await readUpdateStateAgain(app.data.queryClient);
    await vi.waitFor(() => {
      expect(readError.value).not.toBeNull();
    });

    app.devaim.emit('updateChecked', UP_TO_DATE);

    await vi.waitFor(() => {
      expect({ state: state.value, readError: readError.value }).toEqual({ state: UP_TO_DATE, readError: null });
    });
  });

  it('checks while the check runs, then gives the state it returns', async () => {
    const { call: checkForUpdate, answers } = answerWhenTold<[], UpdateState>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(NEVER_CHECKED), checkForUpdate }) });
    const { state, isChecking, checkError, checkNow } = await readUpdatesIn(app);

    checkNow();
    await vi.waitFor(() => {
      expect(isChecking.value).toBe(true);
    });
    answers[0]?.resolve(AVAILABLE);
    await vi.waitFor(() => {
      expect(isChecking.value).toBe(false);
    });

    expect({ state: state.value, checkError: checkError.value, checks: checkForUpdate.mock.calls.length }).toEqual({
      state: AVAILABLE,
      checkError: null,
      checks: 1,
    });
  });

  it('gives why the check failed, after the read it makes and the reads of later shows', async () => {
    const fetchUpdateState = vi.fn(() => Promise.resolve(UP_TO_DATE));
    const checkForUpdate = vi.fn(() => Promise.reject(new Error('gh crashed')));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState, checkForUpdate }) });
    const { checkError, isChecking, checkNow } = await readUpdatesIn(app);

    checkNow();
    await vi.waitFor(() => {
      expect(fetchUpdateState.mock.calls.length).toBe(2);
      expect(checkError.value?.message).toBe('gh crashed');
    });
    await readUpdateStateAgain(app.data.queryClient);

    expect({ checkError: checkError.value?.message, isChecking: isChecking.value, reads: fetchUpdateState.mock.calls.length }).toEqual({
      checkError: 'gh crashed',
      isChecking: false,
      reads: 3,
    });
  });

  it('forgets why the check failed when a check of the main process ends', async () => {
    const checkForUpdate = vi.fn(() => Promise.reject(new Error('gh crashed')));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE), checkForUpdate }) });
    const { state, checkError, checkNow } = await readUpdatesIn(app);
    checkNow();
    await vi.waitFor(() => {
      expect(checkError.value).not.toBeNull();
    });

    app.devaim.emit('updateChecked', AVAILABLE);

    await vi.waitFor(() => {
      expect({ state: state.value, checkError: checkError.value }).toEqual({ state: AVAILABLE, checkError: null });
    });
  });

  it('keeps why the check failed while the window writes other data, such as the settings the switch saves', async () => {
    const checkForUpdate = vi.fn(() => Promise.reject(new Error('gh crashed')));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE), checkForUpdate }) });
    const { checkError, checkNow } = await readUpdatesIn(app);
    checkNow();
    await vi.waitFor(() => {
      expect(checkError.value).not.toBeNull();
    });

    writeSettings(app.data.queryClient, generateSettings({ isUpdateCheckAutomatic: false }));
    app.data.queryClient.setQueryData(['another', 'key'], 'other data');

    expect(checkError.value?.message).toBe('gh crashed');
  });

  it('gives why the check failed when a check of the main process ended while it ran', async () => {
    const { call: checkForUpdate, answers } = answerWhenTold<[], UpdateState>();
    let mainState = UP_TO_DATE;
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(mainState), checkForUpdate }) });
    const { state, checkError, checkNow } = await readUpdatesIn(app);
    checkNow();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });

    mainState = AVAILABLE;
    app.devaim.emit('updateChecked', AVAILABLE);
    answers[0]?.reject(new Error('gh crashed'));

    await vi.waitFor(() => {
      expect({ state: state.value, checkError: checkError.value?.message }).toEqual({ state: AVAILABLE, checkError: 'gh crashed' });
    });
  });

  it('forgets why the check failed as soon as the next check starts', async () => {
    const { call: checkForUpdate, answers } = answerWhenTold<[], UpdateState>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE), checkForUpdate }) });
    const { checkError, isChecking, checkNow } = await readUpdatesIn(app);
    checkNow();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.reject(new Error('gh crashed'));
    await vi.waitFor(() => {
      expect(checkError.value).not.toBeNull();
    });

    checkNow();

    await vi.waitFor(() => {
      expect({ checkError: checkError.value, isChecking: isChecking.value }).toEqual({ checkError: null, isChecking: true });
    });
  });

  it('downloads the installer of the release found, with its size while it runs, then gives what to do next', async () => {
    const { updates, downloadUpdate, answers } = await readAvailableUpdate();

    updates.downloadInstaller();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileRunning = updates.download.value;
    answers[0]?.resolve('install');

    await vi.waitFor(() => {
      expect(updates.download.value?.status).toBe('done');
    });
    expect({ whileRunning, done: updates.download.value, downloads: downloadUpdate.mock.calls.length }).toEqual({
      whileRunning: { status: 'downloading', size: INSTALLER_SIZE },
      done: { status: 'done', nextStep: 'install' },
      downloads: 1,
    });
  });

  it('gives why the download failed', async () => {
    const { updates, answers } = await readAvailableUpdate();
    updates.downloadInstaller();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });

    answers[0]?.reject(new UserFacingError('errors.updates.incompleteDownload', { name: 'devaim_0.7.0_amd64.deb' }));

    await vi.waitFor(() => {
      expect(updates.download.value?.status).toBe('failed');
    });
    expect(updates.download.value).toEqual({
      status: 'failed',
      error: new UserFacingError('errors.updates.incompleteDownload', { name: 'devaim_0.7.0_amd64.deb' }),
    });
  });

  it('starts no second download while one runs', async () => {
    const { updates, downloadUpdate, answers } = await readAvailableUpdate();
    updates.downloadInstaller();
    await vi.waitFor(() => {
      expect(updates.download.value?.status).toBe('downloading');
    });

    updates.downloadInstaller();
    answers[0]?.resolve('install');
    await vi.waitFor(() => {
      expect(updates.download.value?.status).toBe('done');
    });

    expect(downloadUpdate.mock.calls.length).toBe(1);
  });

  it.each([
    { label: 'no check', state: NEVER_CHECKED },
    { label: 'an up-to-date check', state: UP_TO_DATE },
    { label: 'a release with no installer for the system', state: NO_INSTALLER },
  ])('downloads nothing after $label', async ({ state }) => {
    const downloadUpdate = vi.fn(() => Promise.resolve<UpdateNextStep>('install'));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(state), downloadUpdate }) });
    const updates = await readUpdatesIn(app);

    updates.downloadInstaller();
    await Promise.resolve();

    expect({ download: updates.download.value, downloads: downloadUpdate.mock.calls.length }).toEqual({ download: null, downloads: 0 });
  });

  it('gives the download of a release only while the last check found that release', async () => {
    const { app, updates, answers } = await readAvailableUpdate();
    updates.downloadInstaller();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.resolve('replace-app-image');
    await vi.waitFor(() => {
      expect(updates.download.value).toEqual({ status: 'done', nextStep: 'replace-app-image' });
    });

    app.devaim.emit('updateChecked', LATER_AVAILABLE);
    await vi.waitFor(() => {
      expect(updates.state.value).toEqual(LATER_AVAILABLE);
    });
    const afterLaterRelease = updates.download.value;
    app.devaim.emit('updateChecked', AVAILABLE);

    await vi.waitFor(() => {
      expect(updates.state.value).toEqual(AVAILABLE);
    });
    expect({ afterLaterRelease, afterSameRelease: updates.download.value }).toEqual({
      afterLaterRelease: null,
      afterSameRelease: { status: 'done', nextStep: 'replace-app-image' },
    });
  });

  it('opens the page of the release found, and the links of its notes, in the browser', async () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(AVAILABLE), openExternal }) });
    const { openRelease, openLink } = await readUpdatesIn(app);

    openRelease();
    openLink('https://github.com/JaysonGalante/devaim/blob/main/CHANGELOG.md');

    expect(openExternal.mock.calls).toEqual([[RELEASE.url], ['https://github.com/JaysonGalante/devaim/blob/main/CHANGELOG.md']]);
  });

  it('stops following the cache when its screen goes', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE) }) });
    const queryCache = app.data.queryClient.getQueryCache();
    const subscribe = queryCache.subscribe.bind(queryCache);
    const isUnsubscribed: boolean[] = [];
    vi.spyOn(queryCache, 'subscribe').mockImplementation((listener) => {
      const index = isUnsubscribed.push(false) - 1;
      const unsubscribe = subscribe(listener);
      return () => {
        isUnsubscribed[index] = true;
        unsubscribe();
      };
    });
    const { mounted } = await app.mountScreen(
      defineComponent(() => {
        useUpdates();
        return () => null;
      }),
      {},
    );
    const whileShown = [...isUnsubscribed];

    mounted.unmount();
    await nextTick();

    expect({ whileShown, afterwards: isUnsubscribed }).toEqual({ whileShown: [false], afterwards: [true] });
  });

  it('opens no page when the last check found no release', async () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE), openExternal }) });
    const { openRelease } = await readUpdatesIn(app);

    openRelease();

    expect(openExternal.mock.calls).toEqual([]);
  });

  it('opens third-party licenses and exposes why it failed until the next attempt', async () => {
    const openThirdPartyLicenses = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new UserFacingError('errors.about.licensesMissing'))
      .mockResolvedValueOnce();
    const app = createScreenApp({
      devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE), openThirdPartyLicenses }),
    });
    const { openLicenses, licensesError } = await readUpdatesIn(app);

    openLicenses();
    await vi.waitFor(() => {
      expect(licensesError.value).toEqual(new UserFacingError('errors.about.licensesMissing'));
    });

    openLicenses();
    await vi.waitFor(() => {
      expect(licensesError.value).toBeNull();
    });
    expect(openThirdPartyLicenses.mock.calls.length).toBe(2);
  });
});
