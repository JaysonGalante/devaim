import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { EditableSettings, Settings, SettingsChanges, Theme } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { settingsQuery, writeSettings } from './queries.ts';
import { type SettingChoice, useSetting } from './use-setting.ts';

const DARK = generateSettings({ theme: 'dark', shareMemoriesWithAgents: false });
const LIGHT = { ...DARK, theme: 'light' } as const satisfies Settings;
const SYSTEM = { ...DARK, theme: 'system' } as const satisfies Settings;

function useSettingIn<Key extends keyof EditableSettings>(app: ScreenApp, key: Key): Promise<SettingChoice<EditableSettings[Key]>> {
  return app.mountComposable(() => useSetting(key));
}

function readCachedSettings(app: ScreenApp) {
  return app.data.queryClient.getQueryData(settingsQuery(app.data.settings).queryKey);
}

describe('useSetting', () => {
  it('gives the value the settings hold, without reading them again', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, DARK);

    const { value, error } = await useSettingIn(app, 'theme');

    expect({ value: value.value, error: error.value, reads: app.devaim.fetchSettings.mock.calls.length }).toEqual({
      value: 'dark',
      error: null,
      reads: 0,
    });
  });

  it('reads the settings when the window has not read them yet', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchSettings: () => Promise.resolve(LIGHT) }) });

    const { value } = await useSettingIn(app, 'theme');

    await vi.waitFor(() => {
      expect(value.value).toBe('light');
    });
  });

  it('gives the value chosen while it is saved, then the one the settings hold once saved', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { value, change } = await useSettingIn(app, 'theme');

    change('light');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileSaved = { value: value.value, cached: readCachedSettings(app)?.theme };
    answers[0]?.resolve(LIGHT);

    await vi.waitFor(() => {
      expect(readCachedSettings(app)?.theme).toBe('light');
    });
    expect({ whileSaved, value: value.value, calls: call.mock.calls }).toEqual({
      whileSaved: { value: 'light', cached: 'dark' },
      value: 'light',
      calls: [[{ theme: 'light' }]],
    });
  });

  it('saves only the setting of its key, and gives that setting', async () => {
    const updateSettings = vi.fn((changes: Partial<EditableSettings>) => Promise.resolve<Settings>({ ...DARK, ...changes }));
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings }) });
    writeSettings(app.data.queryClient, DARK);
    const { value, change } = await useSettingIn(app, 'shareMemoriesWithAgents');
    const before = value.value;

    change(true);

    await vi.waitFor(() => {
      expect(readCachedSettings(app)?.shareMemoriesWithAgents).toBe(true);
    });
    expect({ before, value: value.value, calls: updateSettings.mock.calls }).toEqual({
      before: false,
      value: true,
      calls: [[{ shareMemoriesWithAgents: true }]],
    });
  });

  it('gives back the value the settings hold when the change is not saved, and why', async () => {
    const failure = new UserFacingError('errors.unexpected', { message: 'Disk full' });
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: () => Promise.reject(failure) }) });
    writeSettings(app.data.queryClient, DARK);
    const { value, error, change } = await useSettingIn(app, 'theme');

    change('light');

    await vi.waitFor(() => {
      expect(error.value).toBe(failure);
    });
    expect({ value: value.value, cached: readCachedSettings(app)?.theme }).toEqual({ value: 'dark', cached: 'dark' });
  });

  it('forgets why the last change was not saved as soon as the user changes the setting again', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { value, error, change } = await useSettingIn(app, 'theme');
    change('light');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.reject(new Error('Disk full'));
    await vi.waitFor(() => {
      expect(error.value).not.toBeNull();
    });

    change('system');

    await vi.waitFor(() => {
      expect({ value: value.value, error: error.value }).toEqual({ value: 'system', error: null });
    });
  });

  it('keeps the value chosen last while the main process answers an earlier change', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { value, change } = await useSettingIn(app, 'theme');
    change('light');
    change('system');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    answers[0]?.resolve(LIGHT);
    await vi.waitFor(() => {
      expect(readCachedSettings(app)?.theme).toBe('light');
    });
    const afterFirstAnswer = value.value;
    answers[1]?.resolve(SYSTEM);

    await vi.waitFor(() => {
      expect(readCachedSettings(app)?.theme).toBe('system');
    });
    expect({ afterFirstAnswer, value: value.value }).toEqual({ afterFirstAnswer: 'system', value: 'system' });
  });

  it('gives back the value of an earlier change, once saved, when the last change is not saved, and why', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { value, error, change } = await useSettingIn(app, 'theme');
    change('light');
    change('system');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    const failure = new Error('Disk full');

    answers[0]?.resolve(LIGHT);
    answers[1]?.reject(failure);

    await vi.waitFor(() => {
      expect(error.value).toBe(failure);
    });
    expect({ value: value.value, cached: readCachedSettings(app)?.theme }).toEqual({ value: 'light', cached: 'light' });
  });

  it('shows no error, and keeps the value chosen last, when an earlier change fails while the last one is saved', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { value, error, change } = await useSettingIn(app, 'theme');
    change('light');
    change('system');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    answers[0]?.reject(new Error('Disk full'));
    await vi.waitFor(() => {
      expect(app.data.queryClient.getMutationCache().getAll()[0]?.state.status).toBe('error');
    });
    const afterFailure = { value: value.value, error: error.value };
    answers[1]?.resolve(SYSTEM);

    await vi.waitFor(() => {
      expect(readCachedSettings(app)?.theme).toBe('system');
    });
    expect({ afterFailure, value: value.value, error: error.value }).toEqual({
      afterFailure: { value: 'system', error: null },
      value: 'system',
      error: null,
    });
  });

  it('runs onSaved once each change is saved, and not when a change fails', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const onSaved = vi.fn();
    const { change } = await app.mountComposable(() => useSetting('areFreeModelsEnabled', { onSaved }));
    change(true);
    change(false);
    change(true);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(3);
    });

    answers[0]?.resolve({ ...DARK, areFreeModelsEnabled: true });
    answers[1]?.reject(new Error('Disk full'));
    await vi.waitFor(() => {
      expect(app.data.queryClient.getMutationCache().getAll()[1]?.state.status).toBe('error');
    });
    const afterTwo = onSaved.mock.calls.length;
    answers[2]?.resolve({ ...DARK, areFreeModelsEnabled: true });

    await vi.waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(2);
    });
    expect(afterTwo).toBe(1);
  });

  it('follows the settings the main process sends', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, DARK);
    const { value } = await useSettingIn(app, 'theme');

    app.devaim.emit('settingsUpdated', LIGHT);

    expect(value.value).toBe('light');
  });

  it('takes the key of a setting the user edits, and gives the type of that setting', () => {
    expectTypeOf(useSetting<'theme'>).returns.toEqualTypeOf<SettingChoice<Theme>>();
    // @ts-expect-error The repositories are not a setting the user edits: they change through calls of their own.
    expectTypeOf(useSetting).toBeCallableWith('repositories');
  });
});
