import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildCard, buildErrorText, buildMutedText, buildPill, h, renderLoaded, setChildren } from '#renderer/shared/dom.ts';
import { translateText } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { ImportItemId, ImportResult, ImportScan } from '#shared/contract';
import type { SettingsContext } from './settings-context.ts';

export function createImportSection(context: SettingsContext): Panel {
  const scanArea = h('div', { class: 'settings-cards' });
  const resultArea = h('div', { 'aria-live': 'polite' });
  const element = h(
    'div',
    { class: 'settings-section' },
    h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, t('Import')),
      buildButton(t('Scan again'), scan, { variant: 'quiet' }),
    ),
    h(
      'p',
      { class: 'muted' },
      t('Bring your setup from another orchestrator. devaim adds what is missing and never overwrites what exists.'),
    ),
    scanArea,
    resultArea,
  );
  return { element, onShow: scan };

  function scan(): void {
    setChildren(resultArea);
    renderLoaded(scanArea, () => devaim.scanImport(), renderScan, t('Looking at your setup…'));
  }

  function renderScan({ source, items }: ImportScan): HTMLElement {
    const checkboxes = new Map<ImportItemId, HTMLInputElement>();
    const importButton = buildButton(
      t('Import the selected items'),
      () => applyImport([...checkboxes].filter(([, input]) => input.checked).map(([id]) => id)),
      { variant: 'primary', size: 'regular' },
    );
    const refreshButton = () => (importButton.disabled = ![...checkboxes.values()].some((input) => input.checked));
    return buildCard(
      { title: t('From {source}', { source }) },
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
              h('span', { class: 'connector-name' }, t(item.label)),
              h('span', { class: 'muted' }, t(item.description)),
            ),
            buildPill(item.count === 0 ? t('Nothing found') : String(item.count), item.count === 0 ? 'neutral' : 'accent'),
          );
        }),
      ),
      h('div', { class: 'form-actions' }, importButton),
    );
  }

  async function applyImport(itemIds: ImportItemId[]): Promise<void> {
    try {
      const results = await devaim.applyImport(itemIds);
      if (!results) return;
      context.refreshSettings().catch(() => {});
      setChildren(resultArea, buildCard({ title: t('Import done') }, h('ul', { class: 'check-list' }, results.map(buildResultLine))));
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
        h('span', {}, t(label)),
        h(
          'span',
          { class: 'muted' },
          t('{imported} imported, {skipped} already there', { imported: importedCount, skipped: skippedCount }),
        ),
        note ? buildMutedText(translateText(note)) : null,
      ),
    );
  }
}
