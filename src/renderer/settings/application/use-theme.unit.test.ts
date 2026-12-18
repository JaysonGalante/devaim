import { describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import type { Settings } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { settingsQuery, writeSettings } from './queries.ts';
import { type ThemeChoice, useTheme } from './use-theme.ts';

const DARK = generateSettings({ theme: 'dark' });
const LIGHT = { ...DARK, theme: 'light' } as const satisfies Settings;
const SYSTEM = { ...DARK, theme: 'system' } as const satisfies Settings;

// What the main process answers when the test says so.
function answerWhenTold<Answer>() {
  const answers: Array<{ resolve(answer: Answer): void; reject(error: unknown): void }> = [];
  const call = vi.fn(
    () =>
      new Promise<Answer>((resolve, reject) => {
        answers.push({ resolve, reject });
      }),
  );
  return { call, answers };
}

async function useThemeIn(app: ScreenApp): Promise<ThemeChoice> {
  let choice: ThemeChoice | undefined;
  await app.mountScreen(
    defineComponent(() => {
      choice = useTheme();
      return () => null;
    }),
    {},
  );
  if (!choice) throw new Error('The screen did not use the theme.');
  return choice;
}

function readCachedTheme(app: ScreenApp) {
  return app.data.queryClient.getQueryData(settingsQuery(app.data.settings).queryKey)?.theme;
}

describe('useTheme', () => {
  it('gives the theme the settings hold, without reading them again', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, DARK);

    const { theme, error } = await useThemeIn(app);

    expect({ theme: theme.value, error: error.value, reads: app.devaim.fetchSettings.mock.calls.length }).toEqual({
      theme: 'dark',
      error: null,
      reads: 0,
    });
  });

  it('reads the settings when the window has not read them yet', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchSettings: () => Promise.resolve(LIGHT) }) });

    const { theme } = await useThemeIn(app);

    await vi.waitFor(() => {
      expect(theme.value).toBe('light');
    });
  });

  it('gives the theme chosen while it is saved, then the one the settings hold once saved', async () => {
    const { call, answers } = answerWhenTold<Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { theme, choose } = await useThemeIn(app);

    choose('light');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileSaved = { theme: theme.value, cached: readCachedTheme(app) };
    answers[0]?.resolve(LIGHT);

    await vi.waitFor(() => {
      expect(readCachedTheme(app)).toBe('light');
    });
    expect({ whileSaved, theme: theme.value, calls: call.mock.calls }).toEqual({
      whileSaved: { theme: 'light', cached: 'dark' },
      theme: 'light',
      calls: [[{ theme: 'light' }]],
    });
  });

  it('gives back the theme the settings hold when the choice is not saved, and why', async () => {
    const failure = new UserFacingError('errors.unexpected', { message: 'Disk full' });
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: () => Promise.reject(failure) }) });
    writeSettings(app.data.queryClient, DARK);
    const { theme, error, choose } = await useThemeIn(app);

    choose('light');

    await vi.waitFor(() => {
      expect(error.value).toBe(failure);
    });
    expect({ theme: theme.value, cached: readCachedTheme(app) }).toEqual({ theme: 'dark', cached: 'dark' });
  });

  it('forgets why the last choice was not saved as soon as the user chooses again', async () => {
    const { call, answers } = answerWhenTold<Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { theme, error, choose } = await useThemeIn(app);
    choose('light');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.reject(new Error('Disk full'));
    await vi.waitFor(() => {
      expect(error.value).not.toBeNull();
    });

    choose('system');

    await vi.waitFor(() => {
      expect({ theme: theme.value, error: error.value }).toEqual({ theme: 'system', error: null });
    });
  });

  it('keeps the theme chosen last while the main process answers an earlier choice', async () => {
    const { call, answers } = answerWhenTold<Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { theme, choose } = await useThemeIn(app);
    choose('light');
    choose('system');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    answers[0]?.resolve(LIGHT);
    await vi.waitFor(() => {
      expect(readCachedTheme(app)).toBe('light');
    });
    const afterFirstAnswer = theme.value;
    answers[1]?.resolve(SYSTEM);

    await vi.waitFor(() => {
      expect(readCachedTheme(app)).toBe('system');
    });
    expect({ afterFirstAnswer, theme: theme.value }).toEqual({ afterFirstAnswer: 'system', theme: 'system' });
  });

  it('shows no error, and keeps the theme chosen last, when an earlier choice fails while the last one is saved', async () => {
    const { call, answers } = answerWhenTold<Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ updateSettings: call }) });
    writeSettings(app.data.queryClient, DARK);
    const { theme, error, choose } = await useThemeIn(app);
    choose('light');
    choose('system');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    answers[0]?.reject(new Error('Disk full'));
    await vi.waitFor(() => {
      expect(app.data.queryClient.getMutationCache().getAll()[0]?.state.status).toBe('error');
    });
    const afterFailure = { theme: theme.value, error: error.value };
    answers[1]?.resolve(SYSTEM);

    await vi.waitFor(() => {
      expect(readCachedTheme(app)).toBe('system');
    });
    expect({ afterFailure, theme: theme.value, error: error.value }).toEqual({
      afterFailure: { theme: 'system', error: null },
      theme: 'system',
      error: null,
    });
  });

  it('follows the settings the main process sends', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, DARK);
    const { theme } = await useThemeIn(app);

    app.devaim.emit('settingsUpdated', LIGHT);

    expect(theme.value).toBe('light');
  });
});
