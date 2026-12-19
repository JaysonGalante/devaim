import { type Mock, afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import { accountsQuery, writeSettings } from '#renderer/settings/index.ts';
import type { ImportItemId, ImportResult, ImportScan, Settings } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateImportResult, generateImportScan } from '#test-support/generators/import-scan.ts';
import { generateAccounts, generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { readImportScanAgain } from './queries.ts';
import { type Import, useImport } from './use-import.ts';

const SCAN = generateImportScan({ commands: 2, agents: 1 });
const RESULTS = [generateImportResult('commands', { importedCount: 2 }), generateImportResult('agents')];
const LATER_RESULTS = [generateImportResult('commands', { importedCount: 0, skippedCount: 2 })];
const NOW = Date.parse('2026-12-19T12:00:00.000Z');

// A main process whose scans of Claude Code give this scan, then those that follow.
function scanEach(...scans: ImportScan[]) {
  const scanImport = vi.fn<() => Promise<ImportScan>>();
  for (const scan of scans.slice(0, -1)) scanImport.mockResolvedValueOnce(scan);
  return scanImport.mockResolvedValue(scans.at(-1) ?? SCAN);
}

// A main process whose imports answer these answers in turn: results, null when the user does not confirm, or an error.
function importEach(...answers: Array<ImportResult[] | null | Error>) {
  const applyImport = vi.fn<(itemIds: ImportItemId[]) => Promise<ImportResult[] | null>>();
  for (const answer of answers)
    applyImport.mockImplementationOnce(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
  return applyImport;
}

async function scanIn(app: ScreenApp): Promise<Import> {
  const importer = await app.mountComposable(useImport);
  await vi.waitFor(() => {
    expect(importer.isScanning.value).toBe(false);
  });
  return importer;
}

// What the last import left: its results, the items they name, or why it failed.
function readOutcome({ results, importError }: Import) {
  return { results: results.value?.map(({ id }) => id) ?? null, importError: importError.value?.message ?? null };
}

// Imports these items and waits until the import ends, whatever the main process answers: Vue Query runs what the
// screen does with the answer before it counts the import as ended.
async function importAndWait(importer: Import, app: ScreenApp, applyImport: Mock, itemIds: ImportItemId[]): Promise<void> {
  const calls = applyImport.mock.calls.length;
  importer.importItems(itemIds);
  await vi.waitFor(() => {
    expect(applyImport).toHaveBeenCalledTimes(calls + 1);
  });
  await vi.waitFor(() => {
    expect(app.data.queryClient.isMutating()).toBe(0);
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useImport', () => {
  it('scans Claude Code once, and gives what it holds with when it was scanned', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const scanImport = scanEach(SCAN);
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport }) });

    const importer = await scanIn(app);

    expect({
      scan: importer.scan.value,
      scanError: importer.scanError.value,
      secondsToScan: Math.floor((importer.scannedAt.value - NOW) / 1000),
      outcome: readOutcome(importer),
      scans: scanImport.mock.calls.length,
    }).toEqual({ scan: SCAN, scanError: null, secondsToScan: 0, outcome: { results: null, importError: null }, scans: 1 });
  });

  it('gives nothing while the first scan has not answered, and that a scan runs', async () => {
    const { call: scanImport } = answerWhenTold<[], ImportScan>();
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport }) });

    const { scan, isScanning, scanError } = await app.mountComposable(useImport);

    expect({ scan: scan.value, isScanning: isScanning.value, scanError: scanError.value }).toEqual({
      scan: undefined,
      isScanning: true,
      scanError: null,
    });
  });

  it('gives why the last scan failed, with what it scanned before, until a scan succeeds', async () => {
    const scanImport = vi
      .fn<() => Promise<ImportScan>>()
      .mockResolvedValueOnce(SCAN)
      .mockRejectedValueOnce(new Error('EACCES: permission denied'))
      .mockResolvedValue(generateImportScan({ commands: 3 }));
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport }) });
    const importer = await scanIn(app);

    importer.scanAgain();
    await vi.waitFor(() => {
      expect(importer.scanError.value).not.toBeNull();
    });
    const afterFailure = { scan: importer.scan.value, scanError: importer.scanError.value?.message };
    importer.scanAgain();
    await vi.waitFor(() => {
      expect(importer.scanError.value).toBeNull();
    });

    expect({ afterFailure, afterSuccess: importer.scan.value }).toEqual({
      afterFailure: { scan: SCAN, scanError: 'EACCES: permission denied' },
      afterSuccess: generateImportScan({ commands: 3 }),
    });
  });

  it.each<{ label: string; scanAgain: (importer: Import, app: ScreenApp) => unknown }>([
    {
      label: 'when the user asks',
      scanAgain: (importer) => {
        importer.scanAgain();
      },
    },
    { label: 'each time the settings view shows the section', scanAgain: (_, app) => readImportScanAgain(app.data.queryClient) },
  ])('scans again $label, with when it scanned, even when Claude Code holds the same', async ({ scanAgain }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const scanImport = scanEach(SCAN);
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport }) });
    const importer = await scanIn(app);
    vi.setSystemTime(NOW + 60_000);

    await scanAgain(importer, app);
    await vi.waitFor(() => {
      expect(scanImport).toHaveBeenCalledTimes(2);
      expect(importer.isScanning.value).toBe(false);
    });

    expect({ scan: importer.scan.value, secondsToScan: Math.floor((importer.scannedAt.value - NOW) / 1000) }).toEqual({
      scan: SCAN,
      secondsToScan: 60,
    });
  });

  it('says that a scan runs until it answers', async () => {
    const { call: scanImport, answers } = answerWhenTold<[], ImportScan>();
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport }) });
    const importer = await app.mountComposable(useImport);
    answers[0]?.resolve(SCAN);
    await vi.waitFor(() => {
      expect(importer.isScanning.value).toBe(false);
    });

    importer.scanAgain();
    await vi.waitFor(() => {
      expect(importer.isScanning.value).toBe(true);
    });
    answers[1]?.resolve(SCAN);

    await vi.waitFor(() => {
      expect(importer.isScanning.value).toBe(false);
    });
  });

  it('imports the items the user checked, then gives what it imported', async () => {
    const applyImport = importEach(RESULTS);
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport: scanEach(SCAN), applyImport }) });
    const importer = await scanIn(app);

    importer.importItems(['commands', 'agents']);

    await vi.waitFor(() => {
      expect(importer.results.value).toEqual(RESULTS);
    });
    expect({ calls: applyImport.mock.calls, importError: importer.importError.value }).toEqual({
      calls: [[['commands', 'agents']]],
      importError: null,
    });
  });

  it('gives what it imported once the settings it changed are read again, for the old sections of Settings', async () => {
    const { call: fetchSettings, answers } = answerWhenTold<[], Settings>();
    const devaim = createFakeDevaim({
      scanImport: scanEach(SCAN),
      applyImport: importEach([generateImportResult('memories')]),
      fetchSettings,
    });
    const app = createScreenApp({ devaim });
    const importer = await scanIn(app);

    importer.importItems(['memories']);
    await vi.waitFor(() => {
      expect(fetchSettings).toHaveBeenCalledTimes(1);
    });
    await nextTick();
    const beforeSettings = readOutcome(importer);
    answers[0]?.resolve(generateSettings({ shareMemoriesWithAgents: true }));

    await vi.waitFor(() => {
      expect(readOutcome(importer)).toEqual({ results: ['memories'], importError: null });
    });
    expect(beforeSettings).toEqual({ results: null, importError: null });
  });

  it('gives why an import failed, instead of what the import before it did, then what the next import did', async () => {
    const applyImport = importEach(RESULTS, new Error('EACCES: permission denied'), LATER_RESULTS);
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport: scanEach(SCAN), applyImport }) });
    const importer = await scanIn(app);

    const outcomes = [];
    for (const expected of [{ results: ['commands', 'agents'] }, { importError: 'EACCES: permission denied' }, { results: ['commands'] }]) {
      importer.importItems(['commands', 'agents']);
      await vi.waitFor(() => {
        expect(readOutcome(importer)).toEqual({ results: null, importError: null, ...expected });
      });
      outcomes.push(readOutcome(importer));
    }

    expect(outcomes).toEqual([
      { results: ['commands', 'agents'], importError: null },
      { results: null, importError: 'EACCES: permission denied' },
      { results: ['commands'], importError: null },
    ]);
  });

  it.each([
    { label: 'what the last import did', before: RESULTS, expected: { results: ['commands', 'agents'], importError: null } },
    {
      label: 'why the last import failed',
      before: new Error('EACCES: permission denied'),
      expected: { results: null, importError: 'EACCES: permission denied' },
    },
  ])('keeps $label when the user does not confirm the next one', async ({ before, expected }) => {
    const applyImport = importEach(before, null);
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport: scanEach(SCAN), applyImport }) });
    const importer = await scanIn(app);
    importer.importItems(['commands']);
    await vi.waitFor(() => {
      expect(readOutcome(importer)).toEqual(expected);
    });

    await importAndWait(importer, app, applyImport, ['commands']);

    expect(readOutcome(importer)).toEqual(expected);
  });

  it('keeps what the last import did while the next one waits for the user to confirm it', async () => {
    const { call: applyImport, answers } = answerWhenTold<[ImportItemId[]], ImportResult[] | null>();
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport: scanEach(SCAN), applyImport }) });
    const importer = await scanIn(app);
    importer.importItems(['commands', 'agents']);
    await vi.waitFor(() => {
      expect(applyImport).toHaveBeenCalledTimes(1);
    });
    answers[0]?.resolve(RESULTS);
    await vi.waitFor(() => {
      expect(importer.results.value).toEqual(RESULTS);
    });

    importer.importItems(['commands']);
    await vi.waitFor(() => {
      expect(applyImport).toHaveBeenCalledTimes(2);
    });
    await nextTick();
    const whileConfirming = readOutcome(importer);
    answers[1]?.resolve(LATER_RESULTS);

    await vi.waitFor(() => {
      expect(readOutcome(importer)).toEqual({ results: ['commands'], importError: null });
    });
    expect(whileConfirming).toEqual({ results: ['commands', 'agents'], importError: null });
  });

  it.each<{ label: string; scanAgain: (importer: Import, app: ScreenApp) => unknown }>([
    {
      label: 'the user asks',
      scanAgain: (importer) => {
        importer.scanAgain();
      },
    },
    { label: 'the settings view shows the section', scanAgain: (_, app) => readImportScanAgain(app.data.queryClient) },
    {
      label: 'the repositories Claude Code is read in change',
      scanAgain: (_, app) => writeSettings(app.data.queryClient, generateSettings({ repositories: [generateRepository()] })),
    },
  ])('forgets what the last import did or why it failed as a scan starts, when $label', async ({ scanAgain }) => {
    const { call: scanImport, answers } = answerWhenTold<[], ImportScan>();
    const applyImport = importEach(RESULTS, new Error('EACCES: permission denied'));
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport, applyImport }) });
    writeSettings(app.data.queryClient, generateSettings());
    const importer = await app.mountComposable(useImport);
    answers[0]?.resolve(SCAN);
    const forgotten = [];
    for (const [index, expected] of [{ results: ['commands', 'agents'] }, { importError: 'EACCES: permission denied' }].entries()) {
      importer.importItems(['commands', 'agents']);
      await vi.waitFor(() => {
        expect(readOutcome(importer)).toEqual({ results: null, importError: null, ...expected });
      });

      const scanned = Promise.resolve(scanAgain(importer, app));
      await vi.waitFor(() => {
        expect(scanImport).toHaveBeenCalledTimes(index + 2);
      });
      forgotten.push({ whileScanning: readOutcome(importer) });
      answers[index + 1]?.resolve(SCAN);
      await scanned;
    }

    expect(forgotten).toEqual([
      { whileScanning: { results: null, importError: null } },
      { whileScanning: { results: null, importError: null } },
    ]);
  });

  it('keeps what the last import did when the window reads other data, such as the accounts', async () => {
    const devaim = createFakeDevaim({
      scanImport: scanEach(SCAN),
      applyImport: importEach(RESULTS),
      fetchAccounts: () => Promise.resolve(generateAccounts()),
    });
    const app = createScreenApp({ devaim });
    const importer = await scanIn(app);
    importer.importItems(['commands', 'agents']);
    await vi.waitFor(() => {
      expect(importer.results.value).toEqual(RESULTS);
    });

    await app.data.queryClient.query(accountsQuery(app.data.settings));

    expect({ outcome: readOutcome(importer), accountReads: devaim.fetchAccounts.mock.calls.length }).toEqual({
      outcome: { results: ['commands', 'agents'], importError: null },
      accountReads: 1,
    });
  });

  it('lets go of the query cache when the screen goes', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport: scanEach(SCAN) }) });
    const queryCache = app.data.queryClient.getQueryCache();
    const subscribe = queryCache.subscribe.bind(queryCache);
    const unsubscribes: Array<Mock<() => void>> = [];
    vi.spyOn(queryCache, 'subscribe').mockImplementation((listener) => {
      const unsubscribe = vi.fn(subscribe(listener));
      unsubscribes.push(unsubscribe);
      return unsubscribe;
    });
    const { island } = await app.mountScreen(
      defineComponent(() => {
        useImport();
        return () => null;
      }),
      {},
    );
    const whileShown = unsubscribes.map((unsubscribe) => unsubscribe.mock.calls.length);

    island.unmount();
    await nextTick();

    expect({ whileShown, afterUnmount: unsubscribes.map((unsubscribe) => unsubscribe.mock.calls.length) }).toEqual({
      whileShown: [0],
      afterUnmount: [1],
    });
  });
});
