import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { mcpServersQuery, modelsQuery, projectConnectorsQuery, recommendedConnectorsQuery } from '#renderer/agents/index.ts';
import { memoriesQuery, memoryQuery } from '#renderer/memories/index.ts';
import { settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import { coreSkillsQuery } from '#renderer/skills/index.ts';
import { type ImportItemId, type ImportResult, type ImportScan, INVOKE_METHODS, type InvokeApi } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { changeSettingsExcept, generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { recordMarksOutside } from '#test-support/marks.ts';
import { type MigrationData, applyImport, connectMigration, importScanQuery, readImportScan } from './queries.ts';

const scan: ImportScan = { source: 'Claude Code', items: [] };
const results: ImportResult[] = [
  { id: 'memories', label: 'domain.importItems.memories.label', importedCount: 2, skippedCount: 0, note: null },
];

function setUpMigration(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: MigrationData = { queryClient, migration: devaim };
  return { devaim, queryClient, data };
}

// Fills the scan, and the keys of other contexts an import can change, so a test sees which ones it marks stale.
function seedEveryKey(queryClient: QueryClient, devaim: FakeDevaim) {
  const keys: Record<string, QueryKey> = {
    scan: importScanQuery(devaim).queryKey,
    memories: memoriesQuery(devaim).queryKey,
    memory: memoryQuery(devaim, 'testing.md').queryKey,
    settings: settingsQuery(devaim).queryKey,
    mcpServers: mcpServersQuery(devaim).queryKey,
    recommendedConnectors: recommendedConnectorsQuery(devaim).queryKey,
    projectConnectors: projectConnectorsQuery(devaim, 'project-1').queryKey,
    models: modelsQuery(devaim).queryKey,
    coreSkills: coreSkillsQuery(devaim).queryKey,
  };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, { seeded: name });
  return {
    listStale: () =>
      Object.entries(keys)
        .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort(),
    listWritten: () =>
      Object.entries(keys)
        .map(([name, key]) => [name, queryClient.getQueryData(key)])
        .filter(([name, cached]) => JSON.stringify(cached) !== JSON.stringify({ seeded: name })),
    listMarksOutside: recordMarksOutside(queryClient),
  };
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

// A read that answers after a timer: only a change that waits for the screen to read again sees its answer.
function answerLater(answer: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer);
      }, 20);
    });
}

describe('what Claude Code holds that devaim can import', () => {
  it('importScanQuery reads through scanImport each time it is asked for', async () => {
    const answer = vi
      .fn()
      .mockResolvedValueOnce(scan)
      .mockResolvedValueOnce({ ...scan, source: 'second' });
    const { devaim, queryClient } = setUpMigration({ scanImport: answer });

    const read = [await queryClient.query(importScanQuery(devaim)), await queryClient.query(importScanQuery(devaim))];

    expect(read.map(({ source }) => source)).toEqual(['Claude Code', 'second']);
    expect(answer.mock.calls).toEqual([[], []]);
  });

  it('is read by the old window for each call, even while an earlier one is still running, and written', async () => {
    const answer = vi
      .fn()
      .mockResolvedValueOnce(scan)
      .mockResolvedValueOnce({ ...scan, source: 'second' });
    const { devaim, queryClient, data } = setUpMigration({ scanImport: answer });

    const read = await Promise.all([readImportScan(data), readImportScan(data)]);

    expect(read.map(({ source }) => source)).toEqual(['Claude Code', 'second']);
    expect(answer).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryData(importScanQuery(devaim).queryKey)?.source).toBe('second');
  });
});

const EVERY_ITEM: ImportItemId[] = [
  'memories',
  'instructions',
  'mcp-servers',
  'permissions',
  'commands',
  'agents',
  'plugin-skills',
  'agent-defaults',
];

describe('importing from Claude Code', () => {
  it.each([
    { items: ['memories'], stale: ['memories', 'memory', 'settings'] },
    { items: ['mcp-servers'], stale: ['mcpServers', 'projectConnectors', 'recommendedConnectors'] },
    { items: ['agent-defaults'], stale: ['settings'] },
    { items: ['instructions', 'permissions', 'commands', 'agents', 'plugin-skills'], stale: [] },
    {
      items: EVERY_ITEM,
      stale: ['mcpServers', 'memories', 'memory', 'projectConnectors', 'recommendedConnectors', 'settings'],
    },
  ] as const)('marks stale what importing $items changes, with no other call', async ({ items, stale }) => {
    const { devaim, queryClient, data } = setUpMigration({ applyImport: () => Promise.resolve(results) });
    const keys = seedEveryKey(queryClient, devaim);

    const returned = await applyImport(data, [...items]);

    expect(returned).toEqual(results);
    expect(devaim.applyImport).toHaveBeenCalledWith(items);
    expect(keys.listWritten()).toEqual([]);
    expect(keys.listStale()).toEqual(stale);
    expect(keys.listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual(['applyImport']);
  });

  it('leaves the cache as it was when the user does not confirm', async () => {
    const { devaim, queryClient, data } = setUpMigration({ applyImport: () => Promise.resolve(null) });
    const keys = seedEveryKey(queryClient, devaim);

    const returned = await applyImport(data, EVERY_ITEM);

    expect(returned).toBeNull();
    expect(keys.listStale()).toEqual([]);
    expect(keys.listMarksOutside()).toEqual([]);
  });

  it('marks stale all that the items would have changed when it fails, and fails the same way', async () => {
    const { devaim, queryClient, data } = setUpMigration({ applyImport: () => Promise.reject(new Error('Config unreadable')) });
    const keys = seedEveryKey(queryClient, devaim);

    await expect(applyImport(data, ['memories', 'agent-defaults'])).rejects.toThrow('Config unreadable');

    expect(keys.listWritten()).toEqual([]);
    expect(keys.listStale()).toEqual(['memories', 'memory', 'settings']);
    expect(keys.listMarksOutside()).toEqual([]);
  });

  // A screen shows each key the import marks stale; one of them answers its second read late, so that the import, to
  // end with every screen read again, has to wait for the mark of that key.
  const SCREENS = {
    memories: { method: 'listMemories', options: (devaim: FakeDevaim) => memoriesQuery(devaim) },
    settings: { method: 'fetchSettings', options: (devaim: FakeDevaim) => settingsQuery(devaim) },
    mcpServers: { method: 'listMcpServers', options: (devaim: FakeDevaim) => mcpServersQuery(devaim) },
    recommendedConnectors: { method: 'listRecommendedConnectors', options: (devaim: FakeDevaim) => recommendedConnectorsQuery(devaim) },
    projectConnectors: { method: 'listConnectors', options: (devaim: FakeDevaim) => projectConnectorsQuery(devaim, 'project-1') },
  } as const;
  const SHOWN = Object.keys(SCREENS) as Array<keyof typeof SCREENS>;

  it.each([
    ...SHOWN.map((late) => ({ call: () => Promise.resolve(results), ends: 'ends', late })),
    ...SHOWN.map((late) => ({ call: () => Promise.reject(new Error('Config unreadable')), ends: 'fails', late })),
  ])('has the screens showing what it marks stale read them again before it $ends, $late answering late', async ({ call, late }) => {
    const reads = Object.fromEntries(
      SHOWN.map((name) => [
        SCREENS[name].method,
        vi
          .fn()
          .mockResolvedValueOnce('first')
          .mockImplementationOnce(name === late ? answerLater('second') : () => Promise.resolve('second')),
      ]),
    );
    const { devaim, queryClient, data } = setUpMigration({ ...reads, applyImport: call });
    const screen = effectScope();
    const queries = screen.run(() => SHOWN.map((name) => useQuery(SCREENS[name].options(devaim) as never, queryClient)));
    try {
      await vi.waitUntil(() => queries?.every((query) => query.isSuccess.value));

      await applyImport(data, ['memories', 'mcp-servers', 'agent-defaults']).catch(() => null);

      expect(Object.values(reads).map((read) => read.mock.calls.length)).toEqual(SHOWN.map(() => 2));
      expect(queries?.map((query) => query.data.value)).toEqual(SHOWN.map(() => 'second'));
    } finally {
      screen.stop();
    }
  });
});

describe('the scan that the settings decide', () => {
  const settings = generateSettings({ repositories: [generateRepository({ path: '/repositories/shop' })] });

  function setUpWatcher() {
    const { devaim, queryClient } = setUpMigration();
    const keys = seedEveryKey(queryClient, devaim);
    writeSettings(queryClient, settings);
    const disconnect = connectMigration({ queryClient, settings: devaim });
    return { devaim, queryClient, keys, disconnect };
  }

  it.each([
    { change: 'the repository path', after: { ...settings, repoPath: '/repositories/other' }, stale: ['scan'] },
    {
      change: 'a repository added',
      after: { ...settings, repositories: [...settings.repositories, generateRepository({ path: '/repositories/blog' })] },
      stale: ['scan'],
    },
    {
      change: 'a repository moved',
      after: { ...settings, repositories: settings.repositories.map((repository) => ({ ...repository, path: '/repositories/moved' })) },
      stale: ['scan'],
    },
    {
      change: 'the base branch of a repository',
      after: { ...settings, repositories: settings.repositories.map((repository) => ({ ...repository, baseBranch: 'develop' })) },
      stale: [],
    },
    { change: 'every other field', after: changeSettingsExcept(settings, ['repoPath', 'repositories']), stale: [] },
  ])('marks the scan stale when the repositories it reads change, with no call: $change', ({ after, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    writeSettings(queryClient, after);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
    expect(keys.listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('marks nothing once it is disconnected', () => {
    const { queryClient, keys, disconnect } = setUpWatcher();

    disconnect();
    writeSettings(queryClient, { ...settings, repoPath: '/repositories/other' });

    expect(keys.listStale()).toEqual([]);
  });
});
