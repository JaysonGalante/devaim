import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { ImportResult, ImportScan } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { text } from '#shared/i18n/text.ts';
import { generateImportResult, generateImportScan } from '#test-support/generators/import-scan.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import ImportSection from './ImportSection.vue';

const SCAN = generateImportScan({ instructions: 1, commands: 2, agents: 1 });
const SCANNED = { scan: SCAN, isScanning: false, scanError: null, scannedAt: 1, results: null, importError: null };
const RESULTS: ImportResult[] = [
  generateImportResult('commands', { importedCount: 2 }),
  generateImportResult('mcp-servers', { importedCount: 0, note: text('errors.connectors.commentedConfigEntries') }),
];
const render = createTextRenderer('en');

// The markup the old section drew (settings/import-section.ts, deleted when the section moved to Vue): its header, the
// area of the scan, then the area of the last import. The look of the section comes from its classes.
function drawOldSection({
  scanArea,
  isScanning = false,
  resultArea = '',
}: {
  scanArea: string;
  isScanning?: boolean;
  resultArea?: string;
}) {
  return [
    '<div class="settings-section"><div class="card-header"><h2 class="settings-section-title">Import</h2>',
    '<button class="button button-quiet button-small" type="button">Scan again</button></div>',
    '<p class="muted">Bring your setup from another orchestrator. devaim adds what is missing and never overwrites what exists.</p>',
    `<div class="settings-cards"${isScanning ? ' aria-busy="true"' : ''}>${scanArea}</div>`,
    `<div aria-live="polite">${resultArea}</div></div>`,
  ].join('');
}

function drawOldScan(scan: ImportScan): string {
  const rows = scan.items.map((item) => {
    const [label, description] = [render(text(item.label)), render(text(item.description))];
    const pill =
      item.count === 0
        ? '<span class="pill tone-neutral">Nothing found</span>'
        : `<span class="pill tone-accent">${String(item.count)}</span>`;
    return (
      `<li class="connector"><input id="import-${item.id}" type="checkbox"${item.count === 0 ? ' disabled=""' : ''}>` +
      `<label class="connector-text" for="import-${item.id}"><span class="connector-name">${label}</span>` +
      `<span class="muted">${description}</span></label>${pill}</li>`
    );
  });
  return (
    `<section class="card"><div class="card-header"><h3 class="card-title">From ${scan.source}</h3></div>` +
    `<ul class="connector-list">${rows.join('')}</ul>` +
    '<div class="form-actions"><button class="button button-primary" type="button">Import the selected items</button></div></section>'
  );
}

const OLD_RESULTS =
  '<section class="card"><div class="card-header"><h3 class="card-title">Import done</h3></div><ul class="check-list">' +
  '<li class="check-item"><span class="check-marker tone-success" aria-hidden="true">✓</span><span class="check-text">' +
  '<span>Custom commands</span><span class="muted">2 imported, 0 already there</span></span></li>' +
  '<li class="check-item"><span class="check-marker tone-success" aria-hidden="true">✓</span><span class="check-text">' +
  `<span>MCP servers</span><span class="muted">0 imported, 0 already there</span><p class="muted">${render(text('errors.connectors.commentedConfigEntries'))}</p>` +
  '</span></li></ul></section>';

// The changes the user approved: each checkbox is described by its description rather than named by it, and the Import
// button is off while no item is checked. Why the last import failed shows in an alert that stays in the page, hidden
// while there is none.
function withApprovedChanges(section: Element): Element {
  for (const description of section.querySelectorAll('.connector-text > .muted')) description.setAttribute('aria-hidden', 'true');
  for (const checkbox of section.querySelectorAll('input')) checkbox.setAttribute('aria-describedby', 'its description');
  const importButton = section.querySelector('.form-actions > button');
  if (importButton && section.querySelectorAll('input:not([disabled])').length === 0) importButton.setAttribute('disabled', '');
  const resultArea = section.querySelector('[aria-live="polite"]');
  if (resultArea && !resultArea.querySelector('.form-error'))
    resultArea.prepend(Object.assign(document.createElement('p'), { className: 'form-error' }));
  const emptyAlert = [...(resultArea?.querySelectorAll('.form-error') ?? [])].find((alert) => alert.textContent === '');
  emptyAlert?.setAttribute('role', 'alert');
  emptyAlert?.setAttribute('hidden', '');
  return section;
}
// Vue gives the ids of the checkboxes and of their descriptions; each label still points to its checkbox (tested apart).
const withoutGeneratedIds = (name: string, value: string) =>
  name === 'id' ? null : ['for', 'aria-describedby'].includes(name) ? 'its id' : value;

function readRows(): Array<{ name: string; count: string | null | undefined; checked: boolean; disabled: boolean }> {
  return screen.getAllByRole<HTMLInputElement>('checkbox').map((checkbox) => ({
    name: checkbox.labels?.[0]?.querySelector('span')?.textContent ?? '',
    count: checkbox.closest('li')?.lastElementChild?.textContent,
    checked: checkbox.checked,
    disabled: checkbox.disabled,
  }));
}

function findImportButton(name = 'Import the selected items'): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

describe('ImportSection', () => {
  it('lists what Claude Code holds in the window language: each item named, described and counted, those found checked', () => {
    renderComponent(ImportSection, { props: SCANNED }, { language: 'fr' });

    const commands = screen.getByRole('checkbox', { name: 'Commandes personnalisées', description: 'Copiées comme commandes OpenCode.' });

    expect({
      title: screen.getByRole('heading', { level: 3 }).textContent,
      rows: readRows(),
      isCommandsChecked: (commands as HTMLInputElement).checked,
      importButton: findImportButton('Importer les éléments cochés').disabled,
    }).toEqual({
      title: 'Depuis Claude Code',
      rows: [
        { name: 'Mémoires', count: 'Rien trouvé', checked: false, disabled: true },
        { name: 'Instructions globales', count: '1', checked: true, disabled: false },
        { name: 'Serveurs MCP', count: 'Rien trouvé', checked: false, disabled: true },
        { name: 'Permissions de commandes', count: 'Rien trouvé', checked: false, disabled: true },
        { name: 'Commandes personnalisées', count: '2', checked: true, disabled: false },
        { name: 'Sous-agents', count: '1', checked: true, disabled: false },
        { name: 'Skills de plugins', count: 'Rien trouvé', checked: false, disabled: true },
        { name: 'Effort et mode auto', count: 'Rien trouvé', checked: false, disabled: true },
      ],
      isCommandsChecked: true,
      importButton: false,
    });
  });

  it('asks to import the items checked, in the order of the list, whatever order the user checks them in', async () => {
    const view = renderComponent(ImportSection, { props: SCANNED });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Global instructions' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Global instructions' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Subagents' }));
    await userEvent.click(findImportButton());

    expect(view.emitted('import')).toEqual([[['instructions', 'commands']]]);
  });

  it.each([
    { label: 'Claude Code holds nothing devaim can import', scan: generateImportScan(), uncheck: [] },
    { label: 'the user unchecked every item found', scan: SCAN, uncheck: ['Global instructions', 'Custom commands', 'Subagents'] },
  ])('leaves the Import button off while no item is checked: $label', async ({ scan, uncheck }) => {
    const view = renderComponent(ImportSection, { props: { ...SCANNED, scan } });

    for (const name of uncheck) await userEvent.click(screen.getByRole('checkbox', { name }));
    await userEvent.click(findImportButton());

    expect({ disabled: findImportButton().disabled, emitted: view.emitted('import') }).toEqual({ disabled: true, emitted: undefined });
  });

  it('checks again the items found after each scan, even when Claude Code holds the same, but not when it draws again', async () => {
    const view = renderComponent(ImportSection, { props: SCANNED });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Custom commands' }));

    await view.rerender({ ...SCANNED, results: RESULTS });
    const afterResults = readRows().map(({ checked }) => checked);
    await view.rerender({ ...SCANNED, results: RESULTS, scannedAt: 2 });

    expect({ afterResults, afterScan: readRows().map(({ checked }) => checked) }).toEqual({
      afterResults: [false, true, false, false, false, true, false, false],
      afterScan: [false, true, false, false, true, true, false, false],
    });
  });

  it('leaves out of the import an item the next scan no longer finds, checked before', async () => {
    const view = renderComponent(ImportSection, { props: SCANNED });

    await view.rerender({ ...SCANNED, scan: generateImportScan({ instructions: 1, agents: 1 }), scannedAt: 2 });
    const commands = readRows()[4];
    await userEvent.click(findImportButton());

    expect({ commands, emitted: view.emitted('import') }).toEqual({
      commands: { name: 'Custom commands', count: 'Nothing found', checked: false, disabled: true },
      emitted: [[['instructions', 'agents']]],
    });
  });

  it('shows that it looks at the setup in place of the items while it scans, or why it could not', async () => {
    const view = renderComponent(ImportSection, { props: { ...SCANNED, isScanning: true } });
    const whileScanning = {
      text: screen.getByText('Looking at your setup…').parentElement?.getAttribute('aria-busy'),
      checkboxes: screen.queryAllByRole('checkbox').length,
    };

    await view.rerender({ ...SCANNED, scanError: new Error('EACCES: permission denied') });

    expect({
      whileScanning,
      alert: screen.getByRole('alert').textContent,
      checkboxes: screen.queryAllByRole('checkbox').length,
      importButton: screen.queryByRole('button', { name: 'Import the selected items' }),
    }).toEqual({ whileScanning: { text: 'true', checkboxes: 0 }, alert: 'EACCES: permission denied', checkboxes: 0, importButton: null });
  });

  it('asks to scan again', async () => {
    const view = renderComponent(ImportSection, { props: SCANNED });

    await userEvent.click(screen.getByRole('button', { name: 'Scan again' }));

    expect(view.emitted('scanAgain')).toEqual([[]]);
  });

  it('shows what the last import did of each item, under the items, with its note', () => {
    renderComponent(ImportSection, { props: { ...SCANNED, results: RESULTS } });

    const card = screen.getByRole('heading', { name: 'Import done' }).closest('section');
    const lines = [...(card?.querySelectorAll('li') ?? [])].map((line) => line.textContent);

    expect(lines).toEqual([
      '✓Custom commands2 imported, 0 already there',
      `✓MCP servers0 imported, 0 already there${render(text('errors.connectors.commentedConfigEntries'))}`,
    ]);
  });

  it('says why the last import failed in an alert under the items, drawn afresh for each failure, even in the same words', async () => {
    const view = renderComponent(ImportSection, { props: { ...SCANNED, importError: new Error('EACCES: permission denied') } });
    const first = screen.getByRole('alert');
    const firstText = first.textContent;

    await view.rerender({ ...SCANNED, importError: new Error('EACCES: permission denied') });
    const second = screen.getByRole('alert');
    const secondText = second.textContent;
    await view.rerender({ ...SCANNED, results: RESULTS });

    expect({
      texts: [firstText, secondText],
      isDrawnAfresh: first !== second,
      isUnderTheItems: second.closest('[aria-live="polite"]')?.previousElementSibling?.classList.contains('settings-cards'),
      afterResults: screen.queryByRole('alert'),
    }).toEqual({
      texts: ['EACCES: permission denied', 'EACCES: permission denied'],
      isDrawnAfresh: true,
      isUnderTheItems: true,
      afterResults: null,
    });
  });

  it('points the label of each item to its checkbox', () => {
    const { container } = renderComponent(ImportSection, { props: SCANNED });

    const pairs = [...container.querySelectorAll('li.connector')].map(
      (row) => row.querySelector('label')?.htmlFor === row.querySelector('input')?.id,
    );

    expect(pairs).toEqual(SCAN.items.map(() => true));
  });

  it.each([
    {
      state: 'scanning',
      props: { ...SCANNED, scan: undefined, isScanning: true },
      old: { scanArea: '<p class="muted">Looking at your setup…</p>', isScanning: true },
    },
    { state: 'scanned', props: SCANNED, old: { scanArea: drawOldScan(SCAN) } },
    { state: 'nothing found', props: { ...SCANNED, scan: generateImportScan() }, old: { scanArea: drawOldScan(generateImportScan()) } },
    {
      state: 'scan failed',
      props: { ...SCANNED, scanError: new Error('EACCES: permission denied') },
      old: { scanArea: '<p class="form-error" role="alert">EACCES: permission denied</p>' },
    },
    { state: 'imported', props: { ...SCANNED, results: RESULTS }, old: { scanArea: drawOldScan(SCAN), resultArea: OLD_RESULTS } },
    {
      state: 'import failed',
      props: { ...SCANNED, importError: new Error('EACCES: permission denied') },
      old: { scanArea: drawOldScan(SCAN), resultArea: '<p class="form-error" role="alert">EACCES: permission denied</p>' },
    },
  ])('draws the markup of the old section, with the changes the user approved, so it keeps its look: $state', ({ props, old }) => {
    const { container } = renderComponent(ImportSection, { props });
    const template = document.createElement('template');
    template.innerHTML = drawOldSection(old);
    const [vue, legacy] = [container.firstElementChild, template.content.firstElementChild];
    if (!vue || !legacy) throw new Error('A section drew nothing.');

    expect(describeMarkup(vue, withoutGeneratedIds)).toEqual(describeMarkup(withApprovedChanges(legacy), withoutGeneratedIds));
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(ImportSection, { props: { ...SCANNED, results: RESULTS } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
