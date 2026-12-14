import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildErrorText, buildPill, buildSwitch, h, setChildren } from '#renderer/shared/dom.ts';
import { filterByQuery, formatError, formatRelativeTime } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { MemorySummary, MemoryType } from '#shared/contract';
import type { SettingsContext } from './settings-context.ts';

const MEMORY_TYPES: MemoryType[] = ['user', 'feedback', 'project', 'reference'];

export function createMemoriesSection(context: SettingsContext): Panel {
  let memories: MemorySummary[] = [];
  let selectedFileName: string | null = null;
  const directoryHint = h('p', { class: 'field-hint mono' });
  const searchInput = h('input', {
    class: 'input',
    type: 'search',
    placeholder: t('settings.memories.search'),
    'aria-label': t('settings.memories.search'),
    onInput: renderList,
  });
  const list = h('ul', { class: 'memory-list', 'aria-label': t('settings.memories.title') });
  const editor = h('div', { class: 'memory-editor' }, h('p', { class: 'empty-state' }, t('settings.memories.pickMemory')));
  const element = h(
    'div',
    { class: 'settings-section' },
    h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, t('settings.memories.title')),
      buildButton(t('settings.memories.newMemory'), showCreateForm),
    ),
    h('p', { class: 'muted' }, t('settings.memories.intro')),
    buildSwitch({
      id: 'share-memories',
      label: t('settings.memories.share'),
      hint: t('settings.memories.shareHint'),
      checked: context.getSettings().shareMemoriesWithAgents,
      onChange: (checked) => context.saveSettings({ shareMemoriesWithAgents: checked }),
    }),
    directoryHint,
    h('div', { class: 'memory-browser' }, h('div', { class: 'memory-sidebar' }, searchInput, list), editor),
  );
  return { element, onShow: loadMemories };

  async function loadMemories(): Promise<void> {
    try {
      const result = await devaim.listMemories();
      memories = result.memories;
      directoryHint.textContent = result.directory;
      renderList();
    } catch (error) {
      setChildren(list, h('li', {}, buildErrorText(error)));
    }
  }

  function renderList(): void {
    const shownMemories = filterByQuery(memories, searchInput.value, (memory) => `${memory.name} ${memory.description}`);
    setChildren(
      list,
      shownMemories.length === 0
        ? h('li', { class: 'muted' }, t('settings.memories.empty'))
        : shownMemories.map((memory) =>
            h(
              'li',
              {},
              h(
                'button',
                {
                  class: `memory-item${memory.fileName === selectedFileName ? ' is-selected' : ''}`,
                  type: 'button',
                  onClick: () => openMemory(memory),
                },
                h('span', { class: 'memory-item-title' }, memory.name ?? memory.fileName, memory.type ? buildPill(memory.type) : null),
                h('span', { class: 'muted memory-item-description' }, memory.description),
              ),
            ),
          ),
    );
  }

  async function openMemory(memory: MemorySummary): Promise<void> {
    selectedFileName = memory.fileName;
    renderList();
    const textarea = h('textarea', {
      class: 'input textarea memory-textarea mono',
      'aria-label': t('settings.memories.contentLabel', { file: memory.fileName }),
      spellcheck: 'false',
    });
    textarea.value = await devaim.readMemory(memory.fileName);
    const status = h(
      'p',
      { class: 'field-hint', role: 'status' },
      t('settings.memories.changed', { time: formatRelativeTime(memory.modifiedAt) }),
    );
    setChildren(
      editor,
      h('div', { class: 'card-header' }, h('h3', { class: 'card-title mono' }, memory.fileName)),
      textarea,
      h(
        'div',
        { class: 'form-actions' },
        buildButton(
          t('common.save'),
          async () => {
            try {
              await devaim.writeMemory(memory.fileName, textarea.value);
              status.textContent = t('settings.memories.saved');
              loadMemories();
            } catch (error) {
              status.textContent = formatError(error);
            }
          },
          { variant: 'primary', size: 'regular' },
        ),
        buildButton(t('common.delete'), () => deleteMemory(memory.fileName), { variant: 'danger-quiet', size: 'regular' }),
        status,
      ),
    );
  }

  async function deleteMemory(fileName: string): Promise<void> {
    if (!(await devaim.deleteMemory(fileName))) return;
    selectedFileName = null;
    setChildren(editor, h('p', { class: 'empty-state' }, t('settings.memories.deleted')));
    loadMemories();
  }

  function showCreateForm(): void {
    selectedFileName = null;
    renderList();
    const nameInput = h('input', {
      id: 'memory-name',
      class: 'input mono',
      type: 'text',
      placeholder: 'run-types-sync-at-end',
      required: true,
    });
    const typeSelect = h(
      'select',
      { id: 'memory-type', class: 'select' },
      MEMORY_TYPES.map((type) => h('option', { value: type }, type)),
    );
    const descriptionInput = h('input', {
      id: 'memory-description',
      class: 'input',
      type: 'text',
      placeholder: t('settings.memories.descriptionPlaceholder'),
      required: true,
    });
    const bodyInput = h('textarea', {
      id: 'memory-body',
      class: 'input textarea',
      rows: '8',
      placeholder: t('settings.memories.contentPlaceholder'),
    });
    const error = h('div', { hidden: true });
    setChildren(
      editor,
      h(
        'form',
        {
          class: 'settings-form',
          onSubmit: async (event: Event) => {
            event.preventDefault();
            try {
              const fileName = await devaim.createMemory({
                name: nameInput.value.trim(),
                type: typeSelect.value as MemoryType,
                description: descriptionInput.value,
                body: bodyInput.value,
              });
              await loadMemories();
              const memory = memories.find((candidate) => candidate.fileName === fileName);
              if (memory) openMemory(memory);
            } catch (createError) {
              setChildren(error, buildErrorText(createError));
              error.hidden = false;
            }
          },
        },
        h('h3', { class: 'card-title' }, t('settings.memories.newMemory')),
        [
          ['memory-name', t('common.name'), nameInput],
          ['memory-type', t('settings.memories.typeLabel'), typeSelect],
          ['memory-description', t('settings.memories.descriptionLabel'), descriptionInput],
          ['memory-body', t('settings.memories.memoryLabel'), bodyInput],
        ].map(([id, label, input]) =>
          h('div', { class: 'field' }, h('label', { class: 'field-label', for: id as string }, label as string), input as HTMLElement),
        ),
        error,
        h(
          'div',
          { class: 'form-actions' },
          buildButton(t('settings.memories.create'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
        ),
      ),
    );
    nameInput.focus();
  }
}
