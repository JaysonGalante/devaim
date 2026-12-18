import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import type { Settings, Theme } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { writeSettings } from '../application/queries.ts';
import AppearanceView from './AppearanceView.vue';

const DARK = generateSettings({ theme: 'dark' });

function readCheckedThemes(): string[] {
  return screen
    .getAllByRole<HTMLInputElement>('radio')
    .filter((radio) => radio.checked)
    .map((radio) => radio.labels?.[0]?.textContent ?? '');
}

describe('AppearanceView', () => {
  it('shows the theme the settings hold, in the window language', async () => {
    const app = createScreenApp({ language: 'fr' });
    writeSettings(app.data.queryClient, DARK);

    await app.mountScreen(AppearanceView, {});

    expect(readCheckedThemes()).toEqual(['Sombre']);
  });

  it('draws nothing until the settings are read, then the theme they hold', async () => {
    let answer: (settings: Settings) => void = () => undefined;
    const fetchSettings = () =>
      new Promise<Settings>((resolve) => {
        answer = resolve;
      });
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchSettings }) });
    const { host } = await app.mountScreen(AppearanceView, {});
    const textBefore = host.textContent;

    answer(DARK);

    await vi.waitFor(() => {
      expect(readCheckedThemes()).toEqual(['Dark']);
    });
    expect(textBefore).toBe('');
  });

  it('saves the theme the user picks, and keeps it checked once saved', async () => {
    const updateSettings = vi.fn((changes: { theme?: Theme }) => Promise.resolve<Settings>({ ...DARK, ...changes }));
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings }) });
    writeSettings(app.data.queryClient, DARK);
    await app.mountScreen(AppearanceView, {});

    await userEvent.click(screen.getByRole('radio', { name: 'Light' }));

    await vi.waitFor(() => {
      expect(updateSettings.mock.calls).toEqual([[{ theme: 'light' }]]);
    });
    expect({ checked: readCheckedThemes(), status: screen.getByRole('status').textContent }).toEqual({ checked: ['Light'], status: '' });
  });

  it('checks the saved theme again when the choice is not saved, and says why in its status line', async () => {
    const app = createScreenApp({
      devaim: createFakeDevaim({
        updateSettings: () => Promise.reject(new UserFacingError('errors.settings.keychainUnavailable')),
      }),
      language: 'fr',
    });
    writeSettings(app.data.queryClient, DARK);
    await app.mountScreen(AppearanceView, {});

    await userEvent.click(screen.getByRole('radio', { name: 'Clair' }));

    await vi.waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(
        "Le trousseau du système n'est pas disponible\u00a0: les secrets ne peuvent pas être enregistrés.",
      );
    });
    expect(readCheckedThemes()).toEqual(['Sombre']);
  });

  it('shows the theme of the settings the main process sends', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, DARK);
    await app.mountScreen(AppearanceView, {});

    app.devaim.emit('settingsUpdated', { ...DARK, theme: 'system' });

    await vi.waitFor(() => {
      expect(readCheckedThemes()).toEqual(['System']);
    });
  });

  it('has no accessibility violations', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, DARK);
    const { host } = await app.mountScreen(AppearanceView, {});

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
