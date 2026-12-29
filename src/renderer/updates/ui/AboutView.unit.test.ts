import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeSettings } from '#renderer/settings/index.ts';
import type { Settings, SettingsChanges, UpdateNextStep, UpdateState } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateRelease } from '#test-support/generators/release.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { generateAvailableCheck, generateUpdateState } from '#test-support/generators/update-state.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { readUpdateStateAgain } from '../application/queries.ts';
import AboutView from './AboutView.vue';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const SETTINGS = generateSettings({ isUpdateCheckAutomatic: true });
const UP_TO_DATE = generateUpdateState({ check: { status: 'up-to-date', checkedAt: new Date(NOW - 2 * HOUR_MS).toISOString() } });
const CHANGELOG_URL = 'https://github.com/JaysonGalante/devaim/blob/main/CHANGELOG.md';
const RELEASE = generateRelease({
  version: '0.7.0',
  notes: `### Added\n\n- A new feature.\n\nSee the [full changelog](${CHANGELOG_URL}).`,
  assets: [{ name: 'devaim_0.7.0_amd64.deb', size: 110_000_000 }],
});
const AVAILABLE = generateUpdateState({
  check: generateAvailableCheck({ release: RELEASE, checkedAt: new Date(NOW - HOUR_MS).toISOString() }),
});

function findAutomaticCheck(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('switch', { name: 'Check for updates automatically' });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AboutView', () => {
  it('shows the version, the switch as the settings hold it, and the last check, in the window language', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE) }), language: 'fr' });
    writeSettings(app.data.queryClient, generateSettings({ isUpdateCheckAutomatic: false }));

    await app.mountScreen(AboutView, {});

    await vi.waitFor(() => {
      expect(screen.getByText('devaim est à jour.')).toBeTruthy();
    });
    expect({
      version: screen.getByText(/^Vous utilisez/).textContent,
      isAutomatic: screen.getByRole<HTMLInputElement>('switch', { name: 'Rechercher les mises à jour automatiquement' }).checked,
      checked: screen.getByText(/^Vérifié/).textContent,
    }).toEqual({ version: 'Vous utilisez devaim 0.6.0.', isAutomatic: false, checked: 'Vérifié il y a 2 heures' });
  });

  it('draws nothing until the settings are read', async () => {
    const { call: fetchSettings, answers } = answerWhenTold<[], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchSettings, fetchUpdateState: () => Promise.resolve(UP_TO_DATE) }) });
    const { host } = await app.mountScreen(AboutView, {});
    const textBefore = host.textContent;

    answers[0]?.resolve(SETTINGS);

    await vi.waitFor(() => {
      expect(screen.getByText('devaim is up to date.')).toBeTruthy();
    });
    expect(textBefore).toBe('');
  });

  it('reads the state again when the settings view shows the section, and counts the time of the check from then', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchUpdateState = vi.fn(() => Promise.resolve(UP_TO_DATE));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState }) });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});
    await vi.waitFor(() => {
      expect(screen.getByText('Checked 2 hours ago')).toBeTruthy();
    });
    vi.setSystemTime(NOW + HOUR_MS);

    await readUpdateStateAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect(screen.getByText('Checked 3 hours ago')).toBeTruthy();
    });
    expect(fetchUpdateState.mock.calls.length).toBe(2);
  });

  it('shows at once the state that a check of the main process brings', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE) }) });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});
    await vi.waitFor(() => {
      expect(screen.getByText('devaim is up to date.')).toBeTruthy();
    });

    app.devaim.emit('updateChecked', AVAILABLE);

    await vi.waitFor(() => {
      expect(screen.getByText('devaim 0.7.0 is out.')).toBeTruthy();
    });
  });

  it('saves the switch the user turns, and keeps it once saved', async () => {
    const updateSettings = vi.fn((changes: SettingsChanges) => Promise.resolve<Settings>({ ...SETTINGS, ...changes }));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE), updateSettings }) });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});

    await userEvent.click(findAutomaticCheck());

    await vi.waitFor(() => {
      expect(updateSettings.mock.calls).toEqual([[{ isUpdateCheckAutomatic: false }]]);
    });
    expect({ isAutomatic: findAutomaticCheck().checked, status: screen.getAllByRole('status')[0]?.textContent }).toEqual({
      isAutomatic: false,
      status: '',
    });
  });

  it('turns the switch back when the change is not saved, and says why under it', async () => {
    const app = createScreenApp({
      devaim: createFakeDevaim({
        fetchUpdateState: () => Promise.resolve(UP_TO_DATE),
        updateSettings: () => Promise.reject(new UserFacingError('errors.settings.keychainUnavailable')),
      }),
    });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});

    await userEvent.click(findAutomaticCheck());

    await vi.waitFor(() => {
      expect(screen.getAllByRole('status')[0]?.textContent).not.toBe('');
    });
    expect(findAutomaticCheck().checked).toBe(true);
  });

  it('checks for an update with Check now, saying it checks while the check runs', async () => {
    const { call: checkForUpdate, answers } = answerWhenTold<[], UpdateState>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE), checkForUpdate }) });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});
    await vi.waitFor(() => {
      expect(screen.getByText('devaim is up to date.')).toBeTruthy();
    });

    const isUnavailable = () => screen.getByRole('button', { name: 'Check now' }).getAttribute('aria-disabled') === 'true';
    await userEvent.click(screen.getByRole('button', { name: 'Check now' }));
    await vi.waitFor(() => {
      expect(screen.getByText('Checking for updates…')).toBeTruthy();
    });
    const whileChecking = isUnavailable();
    answers[0]?.resolve(AVAILABLE);

    await vi.waitFor(() => {
      expect(screen.getByText('devaim 0.7.0 is out.')).toBeTruthy();
    });
    expect({ whileChecking, after: isUnavailable() }).toEqual({ whileChecking: true, after: false });
  });

  it('downloads the installer, saying its size while it runs, then what to do next', async () => {
    const { call: downloadUpdate, answers } = answerWhenTold<[], UpdateNextStep>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(AVAILABLE), downloadUpdate }) });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: 'Download and install' })).toBeTruthy();
    });

    await userEvent.click(screen.getByRole('button', { name: 'Download and install' }));
    await vi.waitFor(() => {
      expect(screen.getByText('Downloading 110 MB…')).toBeTruthy();
    });
    answers[0]?.resolve('install');

    await vi.waitFor(() => {
      expect(screen.getByText('Install it, then restart devaim.')).toBeTruthy();
    });
    expect(downloadUpdate.mock.calls.length).toBe(1);
  });

  it('says why the check failed, in the color of errors', async () => {
    const app = createScreenApp({
      devaim: createFakeDevaim({
        fetchUpdateState: () => Promise.resolve(UP_TO_DATE),
        checkForUpdate: () => Promise.reject(new Error('gh crashed')),
      }),
    });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});
    await vi.waitFor(() => {
      expect(screen.getByText('devaim is up to date.')).toBeTruthy();
    });

    await userEvent.click(screen.getByRole('button', { name: 'Check now' }));

    await vi.waitFor(() => {
      expect(screen.getByText('gh crashed').className).toBe('status-strong form-error');
    });
  });

  it('says why the read failed when the settings view shows the section again', async () => {
    const fetchUpdateState = vi
      .fn<() => Promise<UpdateState>>()
      .mockResolvedValueOnce(UP_TO_DATE)
      .mockRejectedValue(new Error('The store is locked'));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState }) });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});
    await vi.waitFor(() => {
      expect(screen.getByText('devaim is up to date.')).toBeTruthy();
    });

    await readUpdateStateAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect(screen.getByText('The store is locked')).toBeTruthy();
    });
  });

  it('opens the page of the release and the links of its notes in the browser', async () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(AVAILABLE), openExternal }) });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: 'See the release on GitHub' })).toBeTruthy();
    });

    await userEvent.click(screen.getByRole('button', { name: 'See the release on GitHub' }));
    await userEvent.click(screen.getByRole('link', { name: 'full changelog' }));

    expect(openExternal.mock.calls).toEqual([[RELEASE.url], [CHANGELOG_URL]]);
  });

  it('opens third-party licenses and shows why opening failed', async () => {
    const openThirdPartyLicenses = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new UserFacingError('errors.about.licensesMissing'));
    const app = createScreenApp({
      devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(UP_TO_DATE), openThirdPartyLicenses }),
    });
    writeSettings(app.data.queryClient, SETTINGS);
    await app.mountScreen(AboutView, {});

    const button = screen.getByRole('button', { name: 'Open third-party licenses' });
    await userEvent.click(button);
    await userEvent.click(button);

    await vi.waitFor(() => {
      expect(screen.getByText('Third-party licenses are not available yet. Run npm run build first.')).toBeTruthy();
    });
    expect(openThirdPartyLicenses.mock.calls.length).toBe(2);
  });

  it('has no accessibility violations', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchUpdateState: () => Promise.resolve(AVAILABLE) }) });
    writeSettings(app.data.queryClient, SETTINGS);
    const { host } = await app.mountScreen(AboutView, {});
    await vi.waitFor(() => {
      expect(screen.getByText('devaim 0.7.0 is out.')).toBeTruthy();
    });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
