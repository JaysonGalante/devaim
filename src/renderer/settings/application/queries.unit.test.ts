import { QueryClient } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvokeApi, Settings } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateAccounts, generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import {
  type SettingsData,
  accountsQuery,
  addRepository,
  connectSettings,
  logOutOfClaudeCode,
  readAccounts,
  refreshSettings,
  removeRepository,
  setDefaultRepository,
  settingsQuery,
  updateRepository,
  updateSettings,
  writeSettings,
} from './queries.ts';

function setUpSettings(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data: SettingsData = { queryClient, settings: devaim };
  const disconnect = connectSettings(data);
  const readCachedSettings = () => queryClient.getQueryData(settingsQuery(devaim).queryKey);
  return { devaim, queryClient, data, disconnect, readCachedSettings };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the settings in the cache', () => {
  it('refreshes the settings for each call, even while an earlier refresh is still running', async () => {
    const { devaim, data } = setUpSettings({
      fetchSettings: vi
        .fn()
        .mockResolvedValueOnce(generateSettings({ baseBranch: 'one' }))
        .mockResolvedValueOnce(generateSettings({ baseBranch: 'two' })),
    });

    const refreshed = await Promise.all([refreshSettings(data), refreshSettings(data)]);

    expect(refreshed.map(({ baseBranch }) => baseBranch)).toEqual(['one', 'two']);
    expect(devaim.fetchSettings).toHaveBeenCalledTimes(2);
  });

  it('keeps the settings the window starts with, and reads them again only to refresh them', async () => {
    const reread = generateSettings({ baseBranch: 'develop' });
    const { devaim, queryClient, data } = setUpSettings({ fetchSettings: () => Promise.resolve(reread) });
    const started = writeSettings(queryClient, generateSettings());

    const read = await queryClient.query(settingsQuery(devaim));
    const refreshed = await refreshSettings(data);

    expect(read).toEqual(started);
    expect(refreshed).toEqual(reread);
    expect(devaim.fetchSettings).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(settingsQuery(devaim).queryKey)).toEqual(reread);
  });

  it('keeps the settings for as long as the window lives, even when no screen reads them', () => {
    vi.useFakeTimers();
    const { queryClient, readCachedSettings } = setUpSettings();
    const settings = writeSettings(queryClient, generateSettings());

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);

    expect(readCachedSettings()).toEqual(settings);
  });

  it('writes the settings that settingsUpdated carries, until it is disconnected', () => {
    const { devaim, queryClient, disconnect, readCachedSettings } = setUpSettings();
    writeSettings(queryClient, generateSettings());
    const updated = generateSettings({ theme: 'dark' });
    const late = generateSettings({ theme: 'light' });

    devaim.emit('settingsUpdated', updated);
    disconnect();
    devaim.emit('settingsUpdated', late);

    expect(readCachedSettings()).toEqual(updated);
    expect(devaim.countListeners('settingsUpdated')).toBe(0);
  });

  const repository = generateRepository();
  const draft = { path: repository.path, worktreeDir: repository.worktreeDir, baseBranch: 'main', setupCommand: '' };
  it.each([
    {
      change: 'updateSettings',
      method: 'updateSettings',
      run: (data: SettingsData) => updateSettings(data, { baseBranch: 'dev' }),
      args: [{ baseBranch: 'dev' }],
    },
    { change: 'addRepository', method: 'addRepository', run: (data: SettingsData) => addRepository(data, draft), args: [draft] },
    {
      change: 'updateRepository',
      method: 'updateRepository',
      run: (data: SettingsData) => updateRepository(data, repository.id, draft),
      args: [repository.id, draft],
    },
    {
      change: 'removeRepository',
      method: 'removeRepository',
      run: (data: SettingsData) => removeRepository(data, repository.id),
      args: [repository.id],
    },
    {
      change: 'setDefaultRepository',
      method: 'setDefaultRepository',
      run: (data: SettingsData) => setDefaultRepository(data, repository.id),
      args: [repository.id],
    },
  ] as const)('writes the settings that $change returns', async ({ method, run, args }) => {
    const changed: Settings = generateSettings({ repositories: [repository] });
    const { devaim, queryClient, data, readCachedSettings } = setUpSettings({ [method]: () => Promise.resolve(changed) });
    writeSettings(queryClient, generateSettings());

    const returned = await run(data);

    expect(returned).toBe(changed);
    expect(devaim[method]).toHaveBeenCalledWith(...args);
    expect(readCachedSettings()).toEqual(changed);
  });

  it('keeps the settings when a change fails', async () => {
    const { queryClient, data, readCachedSettings } = setUpSettings({ updateSettings: () => Promise.reject(new Error('disk full')) });
    const settings = writeSettings(queryClient, generateSettings());

    await expect(updateSettings(data, { baseBranch: 'dev' })).rejects.toThrow('disk full');

    expect(readCachedSettings()).toEqual(settings);
  });
});

describe('the accounts in the cache', () => {
  it('reads the accounts each time they are asked for', async () => {
    const first = generateAccounts();
    const second = generateAccounts({ github: { isInstalled: true, isLoggedIn: false } });
    const { devaim, queryClient } = setUpSettings({ fetchAccounts: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second) });

    const read = [await queryClient.query(accountsQuery(devaim)), await queryClient.query(accountsQuery(devaim))];

    expect(read).toEqual([first, second]);
  });

  it('reads the accounts for each call, even while an earlier read is still running, and writes what it reads', async () => {
    const beforeSignIn = generateAccounts({ claudeCode: { isInstalled: true, isLoggedIn: false } });
    const afterSignIn = generateAccounts();
    const { devaim, queryClient, data } = setUpSettings({
      fetchAccounts: vi.fn().mockResolvedValueOnce(beforeSignIn).mockResolvedValueOnce(afterSignIn),
    });

    const read = await Promise.all([readAccounts(data), readAccounts(data)]);

    expect(read).toEqual([beforeSignIn, afterSignIn]);
    expect(devaim.fetchAccounts).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryData(accountsQuery(devaim).queryKey)).toEqual(afterSignIn);
  });

  it('writes the accounts that logging out of Claude Code returns', async () => {
    const loggedOut = generateAccounts({ claudeCode: { isInstalled: true, isLoggedIn: false } });
    const { devaim, queryClient, data } = setUpSettings({ logOutOfClaudeCode: () => Promise.resolve(loggedOut) });

    const returned = await logOutOfClaudeCode(data);

    expect(returned).toBe(loggedOut);
    expect(queryClient.getQueryData(accountsQuery(devaim).queryKey)).toEqual(loggedOut);
  });
});
