import { applyImport as importItems, readImportScan } from '#renderer/migration/index.ts';
import { buildButton, buildCard, buildErrorText, buildMutedText, buildPill, h, renderLoaded, setChildren } from '#renderer/shared/dom.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { ImportItemId, ImportResult, ImportScan } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import type { SettingsContext } from './settings-context.ts';

export function createImportSection(context: SettingsContext): Panel {
  const data = windowData();
  const scanArea = h('div', { class: 'settings-cards' });
  const resultArea = h('div', { 'aria-live': 'polite' });
  const element = h(
    'div',
    { class: 'settings-section' },
    h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, text('settings.import.title')),
      buildButton(text('settings.import.scanAgain'), scan, { variant: 'quiet' }),
    ),
    h('p', { class: 'muted' }, text('settings.import.description')),
    scanArea,
    resultArea,
  );
  return { element, onShow: scan };

  function scan(): void {
    setChildren(resultArea);
    renderLoaded(scanArea, () => readImportScan(data), renderScan, text('settings.import.loading'));
  }

  function renderScan({ source, items }: ImportScan): HTMLElement {
    const checkboxes = new Map<ImportItemId, HTMLInputElement>();
    const importButton = buildButton(
      text('settings.import.importSelected'),
      () => applyImport([...checkboxes].filter(([, input]) => input.checked).map(([id]) => id)),
      { variant: 'primary', size: 'regular' },
    );
    const refreshButton = () => (importButton.disabled = ![...checkboxes.values()].some((input) => input.checked));
    return buildCard(
      { title: text('settings.import.source', { source }) },
      h(
        'ul',
        { class: 'connector-list' },
        items.map((item) => {
          const input = h('input', {
            id: `import-${item.id}`,
            type: 'checkbox',
            checked: item.count > 0,
            disabled: item.count === 0,
            onChange: refreshButton,
          });
          checkboxes.set(item.id, input);
          return h(
            'li',
            { class: 'connector' },
            input,
            h(
              'label',
              { class: 'connector-text', for: input.id },
              h('span', { class: 'connector-name' }, text(item.label)),
              h('span', { class: 'muted' }, text(item.description)),
            ),
            buildPill(
              item.count === 0 ? text('settings.import.nothingFound') : String(item.count),
              item.count === 0 ? 'neutral' : 'accent',
            ),
          );
        }),
      ),
      h('div', { class: 'form-actions' }, importButton),
    );
  }

  async function applyImport(itemIds: ImportItemId[]): Promise<void> {
    try {
      const results = await importItems(data, itemIds);
      if (!results) return;
      await context.refreshSettings().catch(() => {});
      setChildren(
        resultArea,
        buildCard({ title: text('settings.import.done') }, h('ul', { class: 'check-list' }, results.map(buildResultLine))),
      );
    } catch (error) {
      setChildren(resultArea, buildErrorText(error));
    }
  }

  function buildResultLine({ label, importedCount, skippedCount, note }: ImportResult): HTMLElement {
    return h(
      'li',
      { class: 'check-item' },
      h('span', { class: 'check-marker tone-success', 'aria-hidden': 'true' }, '✓'),
      h(
        'span',
        { class: 'check-text' },
        h('span', {}, text(label)),
        h('span', { class: 'muted' }, text('settings.import.result', { imported: importedCount, skipped: skippedCount })),
        note ? buildMutedText(note) : null,
      ),
    );
  }
}
