import { describe, expect, it, vi } from 'vitest';
import type { Settings, SettingsChanges } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { settingsQuery, writeSettings } from './queries.ts';
import { type MutedNotifications, useMutedNotifications } from './use-muted-notifications.ts';

const ERRORS_MUTED = generateSettings({ mutedNotificationKinds: ['error'] });

// A main process that saves each change into the settings it was given.
function saveChanges() {
  return vi.fn((changes: SettingsChanges) => Promise.resolve<Settings>({ ...ERRORS_MUTED, ...changes }));
}

function useMutedNotificationsIn(app: ScreenApp): Promise<MutedNotifications> {
  return app.mountComposable(useMutedNotifications);
}

function readCachedMutedKinds(app: ScreenApp) {
  return app.data.queryClient.getQueryData(settingsQuery(app.data.settings).queryKey)?.mutedNotificationKinds;
}

describe('useMutedNotifications', () => {
  it('gives the kinds the settings mute, without reading them again', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, ERRORS_MUTED);

    const { mutedKinds, error } = await useMutedNotificationsIn(app);

    expect({ mutedKinds: mutedKinds.value, error: error.value, reads: app.devaim.fetchSettings.mock.calls.length }).toEqual({
      mutedKinds: ['error'],
      error: null,
      reads: 0,
    });
  });

  it.each([
    { label: 'mutes a kind after those already muted', kind: 'agent-done', isMuted: true, saved: ['error', 'agent-done'] },
    { label: 'unmutes a muted kind', kind: 'error', isMuted: false, saved: [] },
    { label: 'keeps a kind already muted once', kind: 'error', isMuted: true, saved: ['error'] },
    { label: 'saves the same kinds for a kind already on', kind: 'agent-done', isMuted: false, saved: ['error'] },
  ] as const)('$label, and saves only the muted kinds', async ({ kind, isMuted, saved }) => {
    const updateSettings = saveChanges();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings }) });
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    const { mutedKinds, setMuted } = await useMutedNotificationsIn(app);

    setMuted(kind, isMuted);

    await vi.waitFor(() => {
      expect(updateSettings).toHaveBeenCalled();
    });
    await vi.waitFor(() => {
      expect(readCachedMutedKinds(app)).toEqual(saved);
    });
    expect({ calls: updateSettings.mock.calls, mutedKinds: mutedKinds.value }).toEqual({
      calls: [[{ mutedNotificationKinds: saved }]],
      mutedKinds: saved,
    });
  });

  it('starts a second switch from the first while the first is saved, so the second keeps it', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    const { mutedKinds, setMuted } = await useMutedNotificationsIn(app);

    setMuted('agent-done', true);
    setMuted('error', false);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    const whileSaved = mutedKinds.value;
    answers[0]?.resolve({ ...ERRORS_MUTED, mutedNotificationKinds: ['error', 'agent-done'] });
    answers[1]?.resolve({ ...ERRORS_MUTED, mutedNotificationKinds: ['agent-done'] });

    await vi.waitFor(() => {
      expect(readCachedMutedKinds(app)).toEqual(['agent-done']);
    });
    expect({ calls: call.mock.calls, whileSaved, mutedKinds: mutedKinds.value }).toEqual({
      calls: [[{ mutedNotificationKinds: ['error', 'agent-done'] }], [{ mutedNotificationKinds: ['agent-done'] }]],
      whileSaved: ['agent-done'],
      mutedKinds: ['agent-done'],
    });
  });

  it('keeps the first of two switches once saved, and turns back only the second, when the second is not saved', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    const { mutedKinds, error, setMuted } = await useMutedNotificationsIn(app);
    setMuted('agent-done', true);
    setMuted('scheduled-task', true);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    const failure = new Error('Disk full');

    answers[0]?.resolve({ ...ERRORS_MUTED, mutedNotificationKinds: ['error', 'agent-done'] });
    answers[1]?.reject(failure);

    await vi.waitFor(() => {
      expect(error.value).toBe(failure);
    });
    expect({ mutedKinds: mutedKinds.value, cached: readCachedMutedKinds(app) }).toEqual({
      mutedKinds: ['error', 'agent-done'],
      cached: ['error', 'agent-done'],
    });
  });

  it('gives back the kinds the settings mute when the change is not saved, and why', async () => {
    const failure = new Error('Disk full');
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: () => Promise.reject(failure) }) });
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    const { mutedKinds, error, setMuted } = await useMutedNotificationsIn(app);

    setMuted('agent-done', true);

    await vi.waitFor(() => {
      expect(error.value).toBe(failure);
    });
    expect(mutedKinds.value).toEqual(['error']);
  });

  it('saves nothing before the settings are read, as there are no kinds to start from', async () => {
    const updateSettings = saveChanges();
    const app = createScreenApp({
      devaim: createFakeDevaim({ fetchSettings: () => new Promise<Settings>(() => undefined), updateSettings }),
    });
    const { mutedKinds, setMuted } = await useMutedNotificationsIn(app);

    setMuted('agent-done', true);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect({ mutedKinds: mutedKinds.value, calls: updateSettings.mock.calls }).toEqual({ mutedKinds: undefined, calls: [] });
  });

  it('follows the settings the main process sends', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, ERRORS_MUTED);
    const { mutedKinds } = await useMutedNotificationsIn(app);

    app.devaim.emit('settingsUpdated', { ...ERRORS_MUTED, mutedNotificationKinds: ['update-available'] });

    expect(mutedKinds.value).toEqual(['update-available']);
  });
});
