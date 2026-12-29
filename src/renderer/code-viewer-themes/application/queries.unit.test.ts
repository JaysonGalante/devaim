import { QueryClient } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import type { InvokeApi } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateCodeViewerTheme } from '#test-support/generators/code-viewer-theme.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import {
  connectCodeViewerThemes,
  createTheme,
  deleteTheme,
  importTheme,
  resetTheme,
  saveTheme,
  savedThemesQuery,
  writeSavedThemes,
} from './queries.ts';

const [MINE, OTHER] = [generateCodeViewerTheme({ id: 'mine' }), generateCodeViewerTheme({ id: 'other' })];

function setUpThemes(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim({ fetchSettings: () => Promise.resolve(generateSettings({ codeViewerThemeId: 'auto' })), ...calls });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  connectCodeViewerThemes({ queryClient });
  writeSavedThemes(queryClient, [MINE]);
  writeSettings(queryClient, generateSettings({ codeViewerThemeId: 'mine' }));
  return {
    devaim,
    data: { queryClient, codeViewerThemes: devaim, settings: devaim },
    readThemes: () => queryClient.getQueryData(savedThemesQuery(devaim).queryKey),
    readChoice: () => queryClient.getQueryData(settingsQuery(devaim).queryKey)?.codeViewerThemeId,
    areSettingsStale: () => queryClient.getQueryState(settingsQuery(devaim).queryKey)?.isInvalidated,
    isStale: () => queryClient.getQueryState(savedThemesQuery(devaim).queryKey)?.isInvalidated,
  };
}

type ThemesData = ReturnType<typeof setUpThemes>['data'];

describe('the themes that the user made or changed', () => {
  it('are never read again, and stay while no screen shows them', async () => {
    vi.useFakeTimers();
    const { devaim, data, readThemes } = setUpThemes();

    await data.queryClient.query(savedThemesQuery(devaim));
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    vi.useRealTimers();

    expect([readThemes(), devaim.listSavedCodeViewerThemes.mock.calls.length]).toEqual([[MINE], 0]);
  });

  it('are those that each change gives', async () => {
    const { devaim, data, readThemes } = setUpThemes({
      saveCodeViewerTheme: () => Promise.resolve([OTHER]),
      resetCodeViewerTheme: () => Promise.resolve([]),
      createCodeViewerTheme: () => Promise.resolve({ id: 'other', name: 'Other', themes: [MINE, OTHER] }),
    });

    await saveTheme(data, OTHER);
    const saved = readThemes();
    await resetTheme(data, 'nord');
    const reset = readThemes();
    const id = await createTheme(data, OTHER);

    expect({ saved, reset, id, created: readThemes() }).toEqual({ saved: [OTHER], reset: [], id: 'other', created: [MINE, OTHER] });
    expect([devaim.saveCodeViewerTheme.mock.calls, devaim.resetCodeViewerTheme.mock.calls]).toEqual([[[OTHER]], [['nord']]]);
  });

  it('get the one that the user imports, and stay when they choose no file', async () => {
    const answers = [null, { id: 'other', name: 'Other', themes: [MINE, OTHER] }];
    const { data, readThemes } = setUpThemes({ importCodeViewerTheme: () => Promise.resolve(answers.shift() ?? null) });

    const none = [await importTheme(data), readThemes()];
    const added = await importTheme(data);

    expect(none).toEqual([null, [MINE]]);
    expect([added, readThemes()]).toEqual([{ id: 'other', name: 'Other' }, [MINE, OTHER]]);
  });

  it('lose one, and the settings are read again, once the user confirms', async () => {
    const answers = [null, []];
    const { devaim, data, readThemes, readChoice } = setUpThemes({ deleteCodeViewerTheme: () => Promise.resolve(answers.shift() ?? null) });

    const refused = await deleteTheme(data, 'mine');
    const whenRefused = [readThemes(), readChoice(), devaim.fetchSettings.mock.calls.length];
    const deleted = await deleteTheme(data, 'mine');

    expect({ refused, whenRefused }).toEqual({ refused: false, whenRefused: [[MINE], 'mine', 0] });
    expect({ deleted, now: [readThemes(), readChoice()] }).toEqual({ deleted: true, now: [[], 'auto'] });
  });

  it.each([
    { name: 'save', change: (data: ThemesData) => saveTheme(data, MINE) },
    { name: 'reset', change: (data: ThemesData) => resetTheme(data, 'nord') },
    { name: 'creation', change: (data: ThemesData) => createTheme(data, MINE) },
    { name: 'import', change: (data: ThemesData) => importTheme(data) },
    { name: 'deletion', change: (data: ThemesData) => deleteTheme(data, 'mine') },
  ])('are read again after a $name that fails, as it can be half done', async ({ change }) => {
    const fail = () => Promise.reject(new Error('Disk full'));
    const { data, isStale } = setUpThemes({
      saveCodeViewerTheme: fail,
      resetCodeViewerTheme: fail,
      createCodeViewerTheme: fail,
      deleteCodeViewerTheme: fail,
      importCodeViewerTheme: fail,
    });

    await expect(change(data)).rejects.toThrow('Disk full');

    expect(isStale()).toBe(true);
  });

  it('lose one although the settings cannot be read again, which are then stale', async () => {
    const { data, readThemes, areSettingsStale } = setUpThemes({
      deleteCodeViewerTheme: () => Promise.resolve([]),
      fetchSettings: () => Promise.reject(new Error('Busy')),
    });

    const isDeleted = await deleteTheme(data, 'mine');

    expect([isDeleted, readThemes(), areSettingsStale()]).toEqual([true, [], true]);
  });
});
