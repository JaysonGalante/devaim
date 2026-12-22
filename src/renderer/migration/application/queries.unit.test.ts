import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { mcpServersQuery, modelsQuery, projectConnectorsQuery, recommendedConnectorsQuery } from '#renderer/agents/index.ts';
import { memoriesQuery, memoryQuery } from '#renderer/memories/index.ts';
import { settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import { coreSkillsQuery } from '#renderer/skills/index.ts';
import { type ImportItemId, type ImportResult, type ImportScan, INVOKE_METHODS, type InvokeApi } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { changeSettingsExcept, generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { recordMarksOutside } from '#test-support/marks.ts';
import { type MigrationData, applyImport, connectMigration, importScanQuery, readImportScanAgain } from './queries.ts';

const scan: ImportScan = { source: 'Claude Code', items: [] };
const results: ImportResult[] = [
  { id: 'memories', label: 'domain.importItems.memories.label', importedCount: 2, skippedCount: 0, note: null },
];
// The settings as the main process holds them once an import changed them.
const imported = generateSettings({ shareMemoriesWithAgents: true, defaultVariant: 'high' });

function setUpMigration(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim({ fetchSettings: () => Promise.resolve(imported), ...calls });
  const queryClient = new QueryClient();
  const data: MigrationData = { queryClient, migration: devaim, settings: devaim };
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

  it('is scanned again by the screen showing it when the settings view shows the section, and waits for that scan', async () => {
    const scanImport = vi
      .fn()
      .mockResolvedValueOnce(scan)
      .mockImplementationOnce(answerLater({ ...scan, source: 'second' }));
    const { devaim, queryClient } = setUpMigration({ scanImport });
    const screen = effectScope();
    const query = screen.run(() => useQuery(importScanQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => query?.isSuccess.value);

      await readImportScanAgain(queryClient);

      expect({ scans: scanImport.mock.calls.length, source: query?.data.value?.source }).toEqual({ scans: 2, source: 'second' });
    } finally {
      screen.stop();
    }
  });

  it('is scanned by nobody when no screen shows it: the screen scans it as it mounts', async () => {
    const { devaim, queryClient } = setUpMigration({ scanImport: () => Promise.resolve(scan) });
    const keys = seedEveryKey(queryClient, devaim);

    await readImportScanAgain(queryClient);

    expect({ stale: keys.listStale(), calls: listCalledMethods(devaim), outside: keys.listMarksOutside() }).toEqual({
      stale: ['scan'],
      calls: [],
      outside: [],
    });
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
  const READ_SETTINGS = [['settings', imported]];

  it.each([
    { items: ['memories'], stale: ['memories', 'memory'], written: READ_SETTINGS },
    { items: ['mcp-servers'], stale: ['mcpServers', 'projectConnectors', 'recommendedConnectors'], written: [] },
    { items: ['agent-defaults'], stale: [], written: READ_SETTINGS },
    { items: ['instructions', 'permissions', 'commands', 'agents', 'plugin-skills'], stale: [], written: [] },
    {
      items: EVERY_ITEM,
      stale: ['mcpServers', 'memories', 'memory', 'projectConnectors', 'recommendedConnectors'],
      written: READ_SETTINGS,
    },
  ] as const)('marks stale what importing $items changes, and reads again the settings it changes', async ({ items, stale, written }) => {
    const { devaim, queryClient, data } = setUpMigration({ applyImport: () => Promise.resolve(results) });
    const keys = seedEveryKey(queryClient, devaim);

    const returned = await applyImport(data, [...items]);

    expect({
      returned,
      imported: devaim.applyImport.mock.calls,
      written: keys.listWritten(),
      stale: keys.listStale(),
      outside: keys.listMarksOutside(),
      settingsReads: devaim.fetchSettings.mock.calls.length,
    }).toEqual({ returned: results, imported: [[items]], written, stale, outside: [], settingsReads: written.length });
    expect(listCalledMethods(devaim)).toEqual(written.length > 0 ? ['fetchSettings', 'applyImport'] : ['applyImport']);
  });

  // The old window reads the settings from the cache: a mark would leave them as they were there.
  it('gives the settings it changed to the cache, read once it imported, even when no screen shows them', async () => {
    let held = generateSettings({ shareMemoriesWithAgents: false });
    const { queryClient, data } = setUpMigration({
      applyImport: () => {
        held = imported;
        return Promise.resolve(results);
      },
      fetchSettings: () => Promise.resolve(held),
    });
    writeSettings(queryClient, held);

    await applyImport(data, ['memories']);

    expect(queryClient.getQueryData(settingsQuery(data.settings).queryKey)).toEqual(imported);
  });

  it('ends with what it imported when the settings cannot be read again, and marks them stale instead', async () => {
    const { devaim, queryClient, data } = setUpMigration({
      applyImport: () => Promise.resolve(results),
      fetchSettings: () => Promise.reject(new Error('Settings unreadable')),
    });
    const keys = seedEveryKey(queryClient, devaim);

    const returned = await applyImport(data, ['memories', 'agent-defaults']);

    expect({
      returned,
      written: keys.listWritten(),
      stale: keys.listStale(),
      outside: keys.listMarksOutside(),
      settingsReads: devaim.fetchSettings.mock.calls.length,
    }).toEqual({ returned: results, written: [], stale: ['memories', 'memory', 'settings'], outside: [], settingsReads: 1 });
  });

  it('has a screen showing the settings read them again before it ends, when they cannot be read after it', async () => {
    const fetchSettings = vi
      .fn()
      .mockResolvedValueOnce('first')
      .mockRejectedValueOnce(new Error('Settings unreadable'))
      .mockImplementationOnce(answerLater('second'));
    const { devaim, queryClient, data } = setUpMigration({ applyImport: () => Promise.resolve(results), fetchSettings });
    const screen = effectScope();
    const query = screen.run(() => useQuery(settingsQuery(devaim) as never, queryClient));
    try {
      await vi.waitUntil(() => query?.isSuccess.value);

      await applyImport(data, ['agent-defaults']);

      expect({ reads: fetchSettings.mock.calls.length, shown: query?.data.value }).toEqual({ reads: 3, shown: 'second' });
    } finally {
      screen.stop();
    }
  });

  it('leaves the cache as it was when the user does not confirm', async () => {
    const { devaim, queryClient, data } = setUpMigration({ applyImport: () => Promise.resolve(null) });
    const keys = seedEveryKey(queryClient, devaim);

    const returned = await applyImport(data, EVERY_ITEM);

    expect(returned).toBeNull();
    expect(keys.listStale()).toEqual([]);
    expect(keys.listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual(['applyImport']);
  });

  it('marks stale all that the items would have changed when it fails, and fails the same way', async () => {
    const { devaim, queryClient, data } = setUpMigration({ applyImport: () => Promise.reject(new Error('Config unreadable')) });
    const keys = seedEveryKey(queryClient, devaim);

    await expect(applyImport(data, ['memories', 'agent-defaults'])).rejects.toThrow('Config unreadable');

    expect(keys.listWritten()).toEqual([]);
    expect(keys.listStale()).toEqual(['memories', 'memory', 'settings']);
    expect(keys.listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual(['applyImport']);
  });

  // A screen shows each key the import marks stale; one of them answers its second read late, so that the import, to
  // end with every screen read again, has to wait for the mark of that key. The memories, the MCP servers and the
  // recommended connectors are not among them: Settings → Memories and Settings → Connectors read them each time they
  // are shown, so the import marks them without reading them (below).
  const SCREENS = {
    settings: { method: 'fetchSettings', options: (devaim: FakeDevaim) => settingsQuery(devaim) },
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

  it.each([
    { ends: 'ends', call: () => Promise.resolve(results) },
    { ends: 'fails', call: () => Promise.reject(new Error('Config unreadable')) },
  ])(
    'marks the memories, the MCP servers and the recommended connectors stale without reading them, even while a screen shows them, when it $ends',
    async ({ call }) => {
      const listMemories = vi.fn().mockResolvedValue({ directory: '/memories', memories: [] });
      const listMcpServers = vi.fn().mockResolvedValue([]);
      const listRecommendedConnectors = vi.fn().mockResolvedValue([]);
      const { devaim, queryClient, data } = setUpMigration({
        listMemories,
        listMcpServers,
        listRecommendedConnectors,
        applyImport: call,
        fetchSettings: () => Promise.resolve(generateSettings()),
        listConnectors: () => Promise.resolve([]),
      });
      const screen = effectScope();
      const keys = [memoriesQuery(devaim).queryKey, mcpServersQuery(devaim).queryKey, recommendedConnectorsQuery(devaim).queryKey];
      const shown = screen.run(() => [
        useQuery(memoriesQuery(devaim), queryClient),
        useQuery(mcpServersQuery(devaim), queryClient),
        useQuery(recommendedConnectorsQuery(devaim) as never, queryClient),
      ]);
      try {
        await vi.waitUntil(() => shown?.every((query) => query.isSuccess.value));

        await applyImport(data, ['memories', 'mcp-servers']).catch(() => null);

        expect({
          reads: [listMemories, listMcpServers, listRecommendedConnectors].map((read) => read.mock.calls.length),
          isStale: keys.map((queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated),
        }).toEqual({
          reads: [1, 1, 1],
          isStale: [true, true, true],
        });
      } finally {
        screen.stop();
      }
    },
  );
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

  it('is not scanned again when they change while the Import is mounted, hidden or not, until it next shows', async () => {
    const scanImport = vi.fn(() => Promise.resolve(scan));
    const { devaim, queryClient } = setUpMigration({ scanImport });
    writeSettings(queryClient, settings);
    const disconnect = connectMigration({ queryClient, settings: devaim });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(importScanQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      writeSettings(queryClient, { ...settings, repoPath: '/repositories/other' });
      // Vue Query starts the read of a mark on the next tick.
      await nextTick();
      const scansOnChange = { scans: scanImport.mock.calls.length, isFetching: queryClient.isFetching() };
      await readImportScanAgain(queryClient);

      expect({ scansOnChange, scansOnShow: scanImport.mock.calls.length }).toEqual({
        scansOnChange: { scans: 1, isFetching: 0 },
        scansOnShow: 2,
      });
    } finally {
      screen.stop();
      disconnect();
    }
  });

  it('marks nothing once it is disconnected', () => {
    const { queryClient, keys, disconnect } = setUpWatcher();

    disconnect();
    writeSettings(queryClient, { ...settings, repoPath: '/repositories/other' });

    expect(keys.listStale()).toEqual([]);
  });
});
