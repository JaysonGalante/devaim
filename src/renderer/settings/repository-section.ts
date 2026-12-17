import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildPill, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { Repository, RepositoryDraft } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import type { SettingsContext } from './settings-context.ts';

export function createRepositorySection(context: SettingsContext): Panel {
  let editingId: string | null = null;
  let isAdding = false;
  let isBusy = false;

  const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const statusArea = h('p', { class: 'field-hint', role: 'status' });
  const listArea = h('div', { class: 'settings-cards' });
  const addButton = buildButton(text('settings.repositories.add'), () => {
    isAdding = true;
    editingId = null;
    clearMessages();
    render();
    listArea.querySelector<HTMLInputElement>('[data-repo-field="path"]')?.focus();
  });

  const element = h(
    'div',
    { class: 'settings-section' },
    h('div', { class: 'card-header' }, h('h2', { class: 'settings-section-title' }, text('settings.repositories.title')), addButton),
    h('p', { class: 'muted' }, text('settings.repositories.description')),
    errorArea,
    statusArea,
    listArea,
  );

  render();
  return {
    element,
    onShow: () => {
      isAdding = false;
      editingId = null;
      clearMessages();
      render();
    },
  };

  function render(): void {
    const settings = context.getSettings();
    addButton.hidden = isAdding;
    setChildren(
      listArea,
      isAdding ? buildAddCard() : null,
      settings.repositories.map((repository) =>
        editingId === repository.id
          ? buildEditCard(repository)
          : buildRepositoryCard(repository, repository.id === settings.defaultRepositoryId),
      ),
    );
  }

  function buildRepositoryCard(repository: Repository, isDefault: boolean): HTMLElement {
    const name = formatRepositoryName(repository.path);
    const titleId = `repo-card-title-${repository.id}`;
    const setDefaultButton = isDefault
      ? null
      : buildButton(text('settings.repositories.setDefault'), () => void handleSetDefault(repository.id), {
          ariaLabel: text('settings.repositories.setDefaultLabel', { name }),
          disabled: isBusy,
        });
    const editButton = buildButton(
      text('settings.repositories.edit'),
      () => {
        isAdding = false;
        editingId = repository.id;
        clearMessages();
        render();
        listArea.querySelector<HTMLInputElement>('[data-repo-field="path"]')?.focus();
      },
      { ariaLabel: text('settings.repositories.editLabel', { name }), disabled: isBusy },
    );
    editButton.dataset.repoEdit = repository.id;
    const removeButton = buildButton(text('settings.repositories.remove'), () => void handleRemove(repository.id), {
      variant: 'danger-quiet',
      ariaLabel: text('settings.repositories.removeLabel', { name }),
      disabled: isBusy,
    });
    return h(
      'article',
      { class: 'card', 'aria-labelledby': titleId },
      h(
        'div',
        { class: 'card-header' },
        h('h3', { id: titleId, class: 'card-title' }, name, isDefault ? buildPill(text('settings.repositories.default'), 'accent') : null),
        h('div', { class: 'toolbar-actions' }, setDefaultButton, editButton, removeButton),
      ),
      h(
        'dl',
        { class: 'repo-details' },
        buildDetailRow(text('common.repository'), h('span', { class: 'mono' }, repository.path)),
        buildDetailRow(text('settings.repository.worktreeFolder'), h('span', { class: 'mono' }, repository.worktreeDir)),
        buildDetailRow(text('settings.repository.baseBranch'), h('span', { class: 'mono' }, repository.baseBranch)),
        buildDetailRow(
          text('settings.repository.setupCommand'),
          repository.setupCommand
            ? h('span', { class: 'mono' }, repository.setupCommand)
            : h('span', { class: 'muted' }, text('settings.repositories.noSetupCommand')),
        ),
      ),
    );
  }

  function buildAddCard(): HTMLElement {
    return buildFormCard({
      title: text('settings.repositories.add'),
      initial: { path: '', worktreeDir: '', baseBranch: 'main', setupCommand: '' },
      autoFillWorktreeDir: true,
      submitLabel: text('settings.repositories.add'),
      onCancel: () => {
        isAdding = false;
        clearMessages();
        render();
        addButton.focus();
      },
      onSubmit: async (draft) => {
        const updated = await devaim.addRepository(draft);
        context.applySettings(updated);
        isAdding = false;
        showStatus(text('settings.repositories.added'));
        render();
        addButton.focus();
      },
    });
  }

  function buildEditCard(repository: Repository): HTMLElement {
    return buildFormCard({
      title: formatRepositoryName(repository.path),
      initial: {
        path: repository.path,
        worktreeDir: repository.worktreeDir,
        baseBranch: repository.baseBranch,
        setupCommand: repository.setupCommand,
      },
      autoFillWorktreeDir: false,
      submitLabel: text('common.save'),
      onCancel: () => {
        editingId = null;
        clearMessages();
        render();
        focusEditButton(repository.id);
      },
      onSubmit: async (draft) => {
        const updated = await devaim.updateRepository(repository.id, draft);
        context.applySettings(updated);
        editingId = null;
        showStatus(text('settings.repositories.saved'));
        render();
        focusEditButton(repository.id);
      },
    });
  }

  function buildFormCard({
    title,
    initial,
    autoFillWorktreeDir,
    submitLabel,
    onCancel,
    onSubmit,
  }: {
    title: Text | string;
    initial: RepositoryDraft;
    autoFillWorktreeDir: boolean;
    submitLabel: Text;
    onCancel(): void;
    onSubmit(draft: RepositoryDraft): Promise<void>;
  }): HTMLElement {
    let isWorktreeEdited = !autoFillWorktreeDir;
    const pathInput = h('input', {
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      value: initial.path,
      'data-repo-field': 'path',
      onInput: () => {
        if (!isWorktreeEdited) {
          const trimmed = pathInput.value.trim().replace(/[/\\]+$/, '');
          worktreeInput.value = trimmed ? `${trimmed}-worktrees` : '';
        }
      },
    });
    const worktreeInput = h('input', {
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      value: initial.worktreeDir,
      onInput: () => {
        isWorktreeEdited = true;
      },
    });
    const baseBranchInput = h('input', {
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      value: initial.baseBranch,
    });
    const setupInput = h('input', {
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      value: initial.setupCommand,
    });
    const saveButton = buildButton(submitLabel, () => {}, { variant: 'primary', size: 'regular', type: 'submit' });

    const form = h(
      'form',
      {
        class: 'settings-form',
        'aria-label': title,
        onSubmit: async (event: Event) => {
          event.preventDefault();
          clearMessages();
          saveButton.disabled = true;
          try {
            await onSubmit({
              path: pathInput.value,
              worktreeDir: worktreeInput.value,
              baseBranch: baseBranchInput.value,
              setupCommand: setupInput.value,
            });
          } catch (error) {
            showError(error);
            saveButton.disabled = false;
          }
        },
      },
      buildField('repo-path', text('common.repository'), pathInput, text('settings.repository.repositoryHint')),
      buildField('repo-worktree', text('settings.repository.worktreeFolder'), worktreeInput),
      buildField('repo-base-branch', text('settings.repository.baseBranch'), baseBranchInput),
      buildField('repo-setup-command', text('settings.repository.setupCommand'), setupInput, text('settings.repository.setupHint')),
      h('div', { class: 'form-actions' }, saveButton, buildButton(text('common.cancel'), onCancel, { variant: 'quiet', size: 'regular' })),
    );

    return h('article', { class: 'card' }, h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, title)), form);
  }

  async function handleSetDefault(repositoryId: string): Promise<void> {
    if (isBusy) return;
    isBusy = true;
    clearMessages();
    render();
    try {
      const updated = await devaim.setDefaultRepository(repositoryId);
      context.applySettings(updated);
      showStatus(text('settings.repositories.defaultChanged'));
    } catch (error) {
      showError(error);
    } finally {
      isBusy = false;
      render();
      focusEditButton(repositoryId);
    }
  }

  async function handleRemove(repositoryId: string): Promise<void> {
    if (isBusy) return;
    isBusy = true;
    clearMessages();
    render();
    try {
      const updated = await devaim.removeRepository(repositoryId);
      context.applySettings(updated);
      showStatus(text('settings.repositories.removed'));
      isBusy = false;
      render();
      addButton.focus();
      return;
    } catch (error) {
      showError(error);
    }
    isBusy = false;
    render();
    focusEditButton(repositoryId);
  }

  function focusEditButton(repositoryId: string): void {
    const button = listArea.querySelector<HTMLElement>(`[data-repo-edit="${CSS.escape(repositoryId)}"]`);
    (button ?? addButton).focus();
  }

  function clearMessages(): void {
    errorArea.hidden = true;
    statusArea.textContent = '';
  }

  function showError(error: unknown): void {
    setText(errorArea, formatError(error));
    errorArea.hidden = false;
    statusArea.textContent = '';
    errorArea.scrollIntoView({ block: 'nearest' });
  }

  function showStatus(message: Text): void {
    setText(statusArea, message);
    errorArea.hidden = true;
  }
}

function buildField(id: string, label: Text, input: HTMLInputElement, hint?: Text): HTMLDivElement {
  input.id = id;
  const hintId = hint ? `${id}-hint` : null;
  if (hintId) input.setAttribute('aria-describedby', hintId);
  return h(
    'div',
    { class: 'field' },
    h('label', { class: 'field-label', for: id }, label),
    input,
    hint && hintId ? h('p', { id: hintId, class: 'field-hint' }, hint) : null,
  );
}

function buildDetailRow(label: Text, value: HTMLElement): HTMLElement[] {
  return [h('dt', { class: 'muted' }, label), h('dd', {}, value)];
}

export function formatRepositoryName(repoPath: string): string {
  const trimmed = repoPath.replace(/[/\\]+$/, '');
  const parts = trimmed.split(/[/\\]/).filter(Boolean);
  return parts.at(-1) ?? repoPath;
}
