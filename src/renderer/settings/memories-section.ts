import { createMemory, deleteMemory as deleteMemoryFile, readMemories, readMemory, writeMemory } from '#renderer/memories/index.ts';
import { buildButton, buildErrorText, buildPill, buildSwitch, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { filterByQuery } from '#renderer/shared/filter-by-query.ts';
import { formatError, formatRelativeTime } from '#renderer/shared/format.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { MemorySummary, MemoryType } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import type { SettingsContext } from './settings-context.ts';

const MEMORY_TYPES: MemoryType[] = ['user', 'feedback', 'project', 'reference'];

export function createMemoriesSection(context: SettingsContext): Panel {
  const data = windowData();
  let memories: MemorySummary[] = [];
  let selectedFileName: string | null = null;
  const directoryHint = h('p', { class: 'field-hint mono' });
  const searchInput = h('input', {
    class: 'input',
    type: 'search',
    placeholder: text('settings.memories.search'),
    'aria-label': text('settings.memories.search'),
    onInput: renderList,
  });
  const list = h('ul', { class: 'memory-list', 'aria-label': text('settings.memories.title') });
  const editor = h('div', { class: 'memory-editor' }, h('p', { class: 'empty-state' }, text('settings.memories.pickMemory')));
  const shareSwitch = buildSwitch({
    id: 'share-memories',
    label: text('settings.memories.share'),
    hint: text('settings.memories.shareHint'),
    checked: context.getSettings().shareMemoriesWithAgents,
    onChange: (checked) => context.saveSettings({ shareMemoriesWithAgents: checked }),
  });
  const element = h(
    'div',
    { class: 'settings-section' },
    h(
      'div',
      { class: 'card-header' },
      h('h2', { class: 'settings-section-title' }, text('settings.memories.title')),
      buildButton(text('settings.memories.newMemory'), showCreateForm),
    ),
    h('p', { class: 'muted' }, text('settings.memories.intro')),
    shareSwitch,
    directoryHint,
    h('div', { class: 'memory-browser' }, h('div', { class: 'memory-sidebar' }, searchInput, list), editor),
  );
  return { element, onShow: loadMemories };

  async function loadMemories(): Promise<void> {
    const shareInput = shareSwitch.querySelector<HTMLInputElement>('input');
    if (shareInput) shareInput.checked = context.getSettings().shareMemoriesWithAgents;
    try {
      const result = await readMemories(data);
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
        ? h('li', { class: 'muted' }, text('settings.memories.empty'))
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
      'aria-label': text('settings.memories.contentLabel', { file: memory.fileName }),
      spellcheck: 'false',
    });
    textarea.value = await readMemory(data, memory.fileName);
    const status = h(
      'p',
      { class: 'field-hint', role: 'status' },
      text('settings.memories.changed', { time: formatRelativeTime(memory.modifiedAt) }),
    );
    setChildren(
      editor,
      h('div', { class: 'card-header' }, h('h3', { class: 'card-title mono' }, memory.fileName)),
      textarea,
      h(
        'div',
        { class: 'form-actions' },
        buildButton(
          text('common.save'),
          async () => {
            try {
              await writeMemory(data, memory.fileName, textarea.value);
              setText(status, text('settings.memories.saved'));
              loadMemories();
            } catch (error) {
              setText(status, formatError(error));
            }
          },
          { variant: 'primary', size: 'regular' },
        ),
        buildButton(text('common.delete'), () => deleteMemory(memory.fileName), { variant: 'danger-quiet', size: 'regular' }),
        status,
      ),
    );
  }

  async function deleteMemory(fileName: string): Promise<void> {
    if (!(await deleteMemoryFile(data, fileName))) return;
    selectedFileName = null;
    setChildren(editor, h('p', { class: 'empty-state' }, text('settings.memories.deleted')));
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
      placeholder: text('settings.memories.descriptionPlaceholder'),
      required: true,
    });
    const bodyInput = h('textarea', {
      id: 'memory-body',
      class: 'input textarea',
      rows: '8',
      placeholder: text('settings.memories.contentPlaceholder'),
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
              const fileName = await createMemory(data, {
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
        h('h3', { class: 'card-title' }, text('settings.memories.newMemory')),
        (
          [
            ['memory-name', text('common.name'), nameInput],
            ['memory-type', text('settings.memories.typeLabel'), typeSelect],
            ['memory-description', text('settings.memories.descriptionLabel'), descriptionInput],
            ['memory-body', text('settings.memories.memoryLabel'), bodyInput],
          ] as const
        ).map(([id, label, input]) => h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), input)),
        error,
        h(
          'div',
          { class: 'form-actions' },
          buildButton(text('settings.memories.create'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
        ),
      ),
    );
    nameInput.focus();
  }
}
