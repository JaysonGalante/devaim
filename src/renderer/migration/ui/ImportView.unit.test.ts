import type { QueryClient } from '@tanstack/vue-query';
import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import type { ImportItemId, ImportResult, ImportScan } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateImportResult, generateImportScan } from '#test-support/generators/import-scan.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { readImportScanAgain } from '../application/queries.ts';
import ImportView from './ImportView.vue';

const SCAN = generateImportScan({ instructions: 1, commands: 2, agents: 1 });
const RESULTS = [generateImportResult('commands', { importedCount: 2 }), generateImportResult('agents')];

// A main process whose scans of Claude Code give these scans in turn, then the last one.
function scanEach(...scans: ImportScan[]) {
  const scanImport = vi.fn<() => Promise<ImportScan>>();
  for (const scan of scans.slice(0, -1)) scanImport.mockResolvedValueOnce(scan);
  return scanImport.mockResolvedValue(scans.at(-1) ?? SCAN);
}

function readCounts(host: HTMLElement): Array<string | null | undefined> {
  return [...host.querySelectorAll('li.connector')].map((row) => row.lastElementChild?.textContent);
}

async function showImport(calls: Parameters<typeof createFakeDevaim>[0], language: 'en' | 'fr' = 'en') {
  const app = createScreenApp({ devaim: createFakeDevaim(calls), language });
  const { host } = await app.mountScreen(ImportView, {});
  await vi.waitFor(() => {
    expect(readCounts(host)).not.toEqual([]);
  });
  return { app, host };
}

describe('ImportView', () => {
  it('shows that it looks at the setup until Claude Code is scanned, then what it holds, in the window language', async () => {
    const { call: scanImport, answers } = answerWhenTold<[], ImportScan>();
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport }), language: 'fr' });
    const { host } = await app.mountScreen(ImportView, {});
    const shownBefore = host.querySelector('.settings-cards')?.textContent;

    answers[0]?.resolve(SCAN);

    await vi.waitFor(() => {
      expect(readCounts(host)).toEqual(['Rien trouvé', '1', 'Rien trouvé', 'Rien trouvé', '2', '1', 'Rien trouvé', 'Rien trouvé']);
    });
    expect({ shownBefore, source: screen.getByRole('heading', { level: 3 }).textContent }).toEqual({
      shownBefore: 'Analyse de votre configuration…',
      source: 'Depuis Claude Code',
    });
  });

  it.each<{ label: string; scanAgain: (queryClient: QueryClient) => Promise<unknown> }>([
    { label: 'on Scan again', scanAgain: () => userEvent.click(screen.getByRole('button', { name: 'Scan again' })) },
    { label: 'each time the settings view shows the section', scanAgain: (queryClient) => readImportScanAgain(queryClient) },
  ])('scans Claude Code again $label', async ({ scanAgain }) => {
    const scanImport = scanEach(SCAN, generateImportScan({ commands: 3 }));
    const { app, host } = await showImport({ scanImport });

    await scanAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect(readCounts(host)).toEqual([
        'Nothing found',
        'Nothing found',
        'Nothing found',
        'Nothing found',
        '3',
        'Nothing found',
        'Nothing found',
        'Nothing found',
      ]);
    });
    expect(scanImport).toHaveBeenCalledTimes(2);
  });

  it('imports the items the user checked once the main process answers, then says what it imported of each', async () => {
    const applyImport = vi.fn<(itemIds: ImportItemId[]) => Promise<ImportResult[] | null>>(() => Promise.resolve(RESULTS));
    await showImport({ scanImport: scanEach(SCAN), applyImport });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Global instructions' }));
    await userEvent.click(screen.getByRole('button', { name: 'Import the selected items' }));

    await screen.findByRole('heading', { name: 'Import done' });
    expect({
      imported: applyImport.mock.calls,
      lines: [...document.querySelectorAll('.check-item')].map((line) => line.textContent),
    }).toEqual({
      imported: [[['commands', 'agents']]],
      lines: ['✓Custom commands2 imported, 0 already there', '✓Subagents1 imported, 0 already there'],
    });
  });

  it('says why an import failed under the items, which keep their checks, until the next import says what it did', async () => {
    const applyImport = vi
      .fn<(itemIds: ImportItemId[]) => Promise<ImportResult[] | null>>()
      .mockRejectedValueOnce(new Error('EACCES: permission denied'))
      .mockResolvedValueOnce(RESULTS);
    await showImport({ scanImport: scanEach(SCAN), applyImport });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Subagents' }));

    await userEvent.click(screen.getByRole('button', { name: 'Import the selected items' }));
    const alert = await screen.findByRole('alert');
    const afterFailure = {
      alert: alert.textContent,
      checked: screen.getAllByRole<HTMLInputElement>('checkbox').map((checkbox) => checkbox.checked),
    };
    await userEvent.click(screen.getByRole('button', { name: 'Import the selected items' }));
    await screen.findByRole('heading', { name: 'Import done' });

    expect({ afterFailure, alerts: screen.queryAllByRole('alert'), imported: applyImport.mock.calls }).toEqual({
      afterFailure: { alert: 'EACCES: permission denied', checked: [false, true, false, false, true, false, false, false] },
      alerts: [],
      imported: [[['instructions', 'commands']], [['instructions', 'commands']]],
    });
  });

  it('says why it could not scan Claude Code in place of the items, until a scan succeeds', async () => {
    const scanImport = vi
      .fn<() => Promise<ImportScan>>()
      .mockRejectedValueOnce(new Error('EACCES: permission denied'))
      .mockResolvedValue(SCAN);
    const app = createScreenApp({ devaim: createFakeDevaim({ scanImport }) });
    const { host } = await app.mountScreen(ImportView, {});
    const alert = await screen.findByRole('alert');
    const afterFailure = { alert: alert.textContent, rows: readCounts(host).length };

    await userEvent.click(screen.getByRole('button', { name: 'Scan again' }));

    await vi.waitFor(() => {
      expect(readCounts(host)).toHaveLength(8);
    });
    expect({ afterFailure, alerts: screen.queryAllByRole('alert') }).toEqual({
      afterFailure: { alert: 'EACCES: permission denied', rows: 0 },
      alerts: [],
    });
  });

  it('forgets what the last import did when the settings view shows the section again', async () => {
    const { app } = await showImport({ scanImport: scanEach(SCAN), applyImport: () => Promise.resolve(RESULTS) });
    await userEvent.click(screen.getByRole('button', { name: 'Import the selected items' }));
    await screen.findByRole('heading', { name: 'Import done' });

    await readImportScanAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Import done' })).toBeNull();
    });
  });

  it('has no accessibility violations', async () => {
    const { host } = await showImport({ scanImport: scanEach(SCAN), applyImport: () => Promise.resolve(RESULTS) });
    await userEvent.click(screen.getByRole('button', { name: 'Import the selected items' }));
    await screen.findByRole('heading', { name: 'Import done' });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
