import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import type { Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { settingsQuery, writeSettings } from '../application/queries.ts';
import NotificationsView from './NotificationsView.vue';

const ERRORS_MUTED = generateSettings({ mutedNotificationKinds: ['error'] });
const NAMES = ['Scheduled tasks', 'Investigation done', 'Agent finished', 'Errors', 'New release'];
const FRENCH_NAMES = ['Tâches planifiées', 'Investigation terminée', 'Agent terminé', 'Erreurs', 'Nouvelle version'];

function readSwitchesOn(names = NAMES): string[] {
  return names.filter((name) => screen.getByRole<HTMLInputElement>('switch', { name }).checked);
}

describe('NotificationsView', () => {
  it('shows on the kinds the settings do not mute, in the window language', async () => {
    const app = createScreenApp({ language: 'fr' });
    writeSettings(app.data.queryClient, ERRORS_MUTED);

    await app.mountScreen(NotificationsView, {});

    expect(readSwitchesOn(FRENCH_NAMES)).toEqual(['Tâches planifiées', 'Investigation terminée', 'Agent terminé', 'Nouvelle version']);
  });

  it('draws nothing until the settings are read, then the kinds they mute', async () => {
    const { call: fetchSettings, answers } = answerWhenTold<[], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchSettings }) });
    const { host } = await app.mountScreen(NotificationsView, {});
    const textBefore = host.textContent;

    answers[0]?.resolve(ERRORS_MUTED);

    await vi.waitFor(() => {
      expect(readSwitchesOn()).toEqual(['Scheduled tasks', 'Investigation done', 'Agent finished', 'New release']);
    });
    expect(textBefore).toBe('');
  });

  it('saves the kind the user turns off, and keeps it off once saved', async () => {
    const updateSettings = vi.fn((changes: SettingsChanges) => Promise.resolve<Settings>({ ...ERRORS_MUTED, ...changes }));
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings }) });
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    await app.mountScreen(NotificationsView, {});

    await userEvent.click(screen.getByRole('switch', { name: 'Agent finished' }));

    await vi.waitFor(() => {
      expect(updateSettings.mock.calls).toEqual([[{ mutedNotificationKinds: ['error', 'agent-done'] }]]);
    });
    expect({ on: readSwitchesOn(), status: screen.getByRole('status').textContent }).toEqual({
      on: ['Scheduled tasks', 'Investigation done', 'New release'],
      status: '',
    });
  });

  it('keeps the first of two switches turned before the first is saved', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    await app.mountScreen(NotificationsView, {});
    await userEvent.click(screen.getByRole('switch', { name: 'Agent finished' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Errors' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    for (const [index, answer] of answers.entries()) answer.resolve({ ...ERRORS_MUTED, ...call.mock.calls[index]?.[0] });

    await vi.waitFor(() => {
      expect(app.data.queryClient.getQueryData(settingsQuery(app.data.settings).queryKey)?.mutedNotificationKinds).toEqual(['agent-done']);
    });
    expect({ on: readSwitchesOn(), calls: call.mock.calls }).toEqual({
      on: ['Scheduled tasks', 'Investigation done', 'Errors', 'New release'],
      calls: [[{ mutedNotificationKinds: ['error', 'agent-done'] }], [{ mutedNotificationKinds: ['agent-done'] }]],
    });
  });

  it('turns the switch back when the change is not saved, and says why in its status line', async () => {
    const app = createScreenApp({
      devaim: createFakeDevaim({
        updateSettings: () => Promise.reject(new UserFacingError('errors.settings.keychainUnavailable')),
      }),
      language: 'fr',
    });
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    await app.mountScreen(NotificationsView, {});

    await userEvent.click(screen.getByRole('switch', { name: 'Agent terminé' }));

    await vi.waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(
        "Le trousseau du système n'est pas disponible\u00a0: les secrets ne peuvent pas être enregistrés.",
      );
    });
    expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Agent terminé' }).checked).toBe(true);
  });

  it('shows the kinds of the settings the main process sends', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    await app.mountScreen(NotificationsView, {});

    app.devaim.emit('settingsUpdated', { ...ERRORS_MUTED, mutedNotificationKinds: ['update-available'] });

    await vi.waitFor(() => {
      expect(readSwitchesOn()).toEqual(['Scheduled tasks', 'Investigation done', 'Agent finished', 'Errors']);
    });
  });

  it('has no accessibility violations', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    const { host } = await app.mountScreen(NotificationsView, {});

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
