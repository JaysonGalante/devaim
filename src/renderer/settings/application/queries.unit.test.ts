import { QueryClient, useQuery } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { effectScope } from 'vue';
import type { AccountsSummary, InvokeApi, Settings, SettingsChanges } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateAccounts, generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import {
  type SettingsData,
  accountsQuery,
  addRepository,
  connectSettings,
  logOutOfClaudeCode,
  readAccountsAgain,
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

  it.each([
    { change: 'addRepository', method: 'addRepository', run: (data: SettingsData) => addRepository(data, draft) },
    { change: 'updateRepository', method: 'updateRepository', run: (data: SettingsData) => updateRepository(data, repository.id, draft) },
    { change: 'removeRepository', method: 'removeRepository', run: (data: SettingsData) => removeRepository(data, repository.id) },
    {
      change: 'setDefaultRepository',
      method: 'setDefaultRepository',
      run: (data: SettingsData) => setDefaultRepository(data, repository.id),
    },
  ] as const)(
    'reads the settings again for a screen showing them when $change fails, before it fails the same way',
    async ({ method, run }) => {
      const failure = new Error('The repository is still used by 1 project.');
      const reread = generateSettings({ repositories: [repository], defaultRepositoryId: repository.id });
      // The read answers after a timer: a change that did not wait for it would fail before the settings are read.
      const { devaim, queryClient, data, readCachedSettings } = setUpSettings({
        [method]: () => Promise.reject(failure),
        fetchSettings: () =>
          new Promise<Settings>((resolve) => {
            setTimeout(() => {
              resolve(reread);
            }, 5);
          }),
      });
      writeSettings(queryClient, generateSettings());
      const screen = effectScope();
      screen.run(() => useQuery(settingsQuery(devaim), queryClient));
      onTestFinished(() => {
        screen.stop();
      });

      const outcome = await run(data).catch((error: unknown) => error);

      expect({ outcome, reads: devaim.fetchSettings.mock.calls.length, cached: readCachedSettings() }).toEqual({
        outcome: failure,
        reads: 1,
        cached: reread,
      });
    },
  );

  it('marks the settings stale when a change of the repositories fails, and nothing else, not even the accounts', async () => {
    const { devaim, queryClient, data } = setUpSettings({ addRepository: () => Promise.reject(new Error('disk full')) });
    writeSettings(queryClient, generateSettings());
    queryClient.setQueryData(accountsQuery(devaim).queryKey, generateAccounts());
    const marks = vi.spyOn(queryClient, 'invalidateQueries');

    await expect(addRepository(data, draft)).rejects.toThrow('disk full');

    expect({
      marked: marks.mock.calls.map(([filters]) => (filters as { queryKey?: unknown } | undefined)?.queryKey),
      stale: queryClient
        .getQueryCache()
        .findAll()
        .filter((query) => query.state.isInvalidated)
        .map((query) => query.queryKey),
    }).toEqual({ marked: [['settings', 'current']], stale: [['settings', 'current']] });
  });

  it('reads nothing when a change of the repositories fails while no screen shows the settings', async () => {
    const { devaim, queryClient, data, readCachedSettings } = setUpSettings({
      removeRepository: () => Promise.reject(new Error('The default repository cannot be removed.')),
      fetchSettings: () => Promise.resolve(generateSettings({ baseBranch: 'develop' })),
    });
    const settings = writeSettings(queryClient, generateSettings());

    await expect(removeRepository(data, repository.id)).rejects.toThrow('The default repository cannot be removed.');

    expect({ reads: devaim.fetchSettings.mock.calls.length, cached: readCachedSettings() }).toEqual({ reads: 0, cached: settings });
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

  it('reads the accounts again for a screen showing them, as when Settings → Accounts shows', async () => {
    const first = generateAccounts({ claudeCode: { isInstalled: true, isLoggedIn: false } });
    const second = generateAccounts();
    const { devaim, queryClient } = setUpSettings({ fetchAccounts: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second) });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(accountsQuery(devaim), queryClient));
    onTestFinished(() => {
      screen.stop();
    });
    await vi.waitUntil(() => shown?.isSuccess.value);

    await readAccountsAgain(queryClient);

    expect({ reads: devaim.fetchAccounts.mock.calls.length, shown: shown?.data.value }).toEqual({ reads: 2, shown: second });
  });

  it('reads nothing when no screen shows the accounts', async () => {
    const { devaim, queryClient } = setUpSettings({ fetchAccounts: () => Promise.resolve(generateAccounts()) });

    await readAccountsAgain(queryClient);

    expect(devaim.fetchAccounts).not.toHaveBeenCalled();
  });

  it('writes the accounts that logging out of Claude Code returns', async () => {
    const loggedOut = generateAccounts({ claudeCode: { isInstalled: true, isLoggedIn: false } });
    const { devaim, queryClient, data } = setUpSettings({ logOutOfClaudeCode: () => Promise.resolve(loggedOut) });

    const returned = await logOutOfClaudeCode(data);

    expect(returned).toBe(loggedOut);
    expect(queryClient.getQueryData(accountsQuery(devaim).queryKey)).toEqual(loggedOut);
  });

  const SAVED = generateSettings({ trelloApiKey: 'key', confluenceSiteUrl: 'https://acme.atlassian.net', confluenceEmail: 'me@acme.dev' });
  const BEFORE = generateAccounts({ figma: { isConnected: false } });
  const AFTER = generateAccounts({ figma: { isConnected: true, name: 'demo (demo@example.com)' } });

  // A screen showing the accounts, read once, whose next read answers after a timer: only a save that waits for the
  // screen to read them again sees its answer.
  async function showAccounts(calls: Partial<InvokeApi>) {
    const fetchAccounts = vi
      .fn<() => Promise<AccountsSummary>>()
      .mockResolvedValueOnce(BEFORE)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            setTimeout(() => {
              resolve(AFTER);
            }, 20);
          }),
      );
    const { devaim, queryClient, data } = setUpSettings({ fetchAccounts, ...calls });
    writeSettings(queryClient, SAVED);
    const screen = effectScope();
    const shown = screen.run(() => useQuery(accountsQuery(devaim), queryClient));
    onTestFinished(() => {
      screen.stop();
    });
    await vi.waitUntil(() => shown?.isSuccess.value);
    return { data, fetchAccounts, shown: () => shown?.data.value };
  }

  it.each<{ label: string; changes: SettingsChanges }>([
    { label: 'a token of Figma', changes: { secrets: { figmaToken: 'figd_new' } } },
    { label: 'a token of Trello', changes: { secrets: { trelloToken: 'new' } } },
    { label: 'a token of Confluence', changes: { secrets: { confluenceApiToken: 'new' } } },
    { label: 'the API key of Trello', changes: { trelloApiKey: 'other key' } },
    { label: 'the site of Confluence', changes: { confluenceSiteUrl: 'https://other.atlassian.net' } },
    { label: 'the email of Confluence', changes: { confluenceEmail: 'other@acme.dev' } },
  ])('has a screen showing the accounts read them again before a save of $label resolves', async ({ changes }) => {
    const { data, fetchAccounts, shown } = await showAccounts({
      updateSettings: (sent) => Promise.resolve<Settings>({ ...SAVED, ...sent }),
    });

    await updateSettings(data, changes);

    expect({ reads: fetchAccounts.mock.calls.length, shown: shown() }).toEqual({ reads: 2, shown: AFTER });
  });

  it.each<{ label: string; changes: SettingsChanges }>([
    { label: 'another setting', changes: { agentLanguage: 'French' } },
    {
      label: 'the same Trello API key and Confluence site and email',
      changes: { trelloApiKey: 'key', confluenceSiteUrl: 'https://acme.atlassian.net', confluenceEmail: 'me@acme.dev' },
    },
    { label: 'empty tokens, which the main process does not save', changes: { secrets: { figmaToken: '', trelloToken: '' } } },
    { label: 'no token', changes: { trelloApiKey: 'key', secrets: {} } },
  ])('leaves the accounts alone when a save changes nothing they show: $label', async ({ changes }) => {
    const { data, fetchAccounts, shown } = await showAccounts({
      updateSettings: (sent) => Promise.resolve<Settings>({ ...SAVED, ...sent }),
    });

    await updateSettings(data, changes);

    expect({ reads: fetchAccounts.mock.calls.length, shown: shown() }).toEqual({ reads: 1, shown: BEFORE });
  });

  it('marks the accounts stale when the window had not read the settings before the save', async () => {
    const { devaim, queryClient, data } = setUpSettings({ updateSettings: () => Promise.resolve(SAVED) });
    queryClient.setQueryData(accountsQuery(devaim).queryKey, BEFORE);

    await updateSettings(data, { trelloApiKey: 'key' });

    expect(queryClient.getQueryState(accountsQuery(devaim).queryKey)?.isInvalidated).toBe(true);
  });

  it('leaves the accounts alone when a save fails, as the main process then saves nothing', async () => {
    const { data, fetchAccounts, shown } = await showAccounts({ updateSettings: () => Promise.reject(new Error('disk full')) });

    await expect(updateSettings(data, { secrets: { figmaToken: 'figd_new' } })).rejects.toThrow('disk full');

    expect({ reads: fetchAccounts.mock.calls.length, shown: shown() }).toEqual({ reads: 1, shown: BEFORE });
  });
});
