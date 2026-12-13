import { buildButton, h } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { openModal } from '#renderer/shared/modal.ts';
import type { ProjectFolder } from '#shared/contract';
import { listFolderChoices } from '#shared/folder-tree.ts';

const MAX_FOLDER_NAME_LENGTH = 60;
const DEPTH_INDENT = ' ';

export function openFolderNameDialog({
  title,
  confirmLabel,
  initialName = '',
  save,
}: {
  title: string;
  confirmLabel: string;
  initialName?: string;
  save(name: string): Promise<ProjectFolder>;
}): Promise<ProjectFolder | null> {
  return openModal<ProjectFolder>(
    title,
    (close) => {
      const input = h('input', {
        id: 'folder-name',
        class: 'input',
        type: 'text',
        autocomplete: 'off',
        required: true,
        maxlength: String(MAX_FOLDER_NAME_LENGTH),
        value: initialName,
      });
      return buildDialogForm({ title, confirmLabel, field: buildField(t('Name'), input), close, submit: () => save(input.value) });
    },
    { size: 'narrow' },
  );
}

export async function openMoveDialog({
  title,
  folders,
  currentFolderId,
  excludedIds,
  move,
}: {
  title: string;
  folders: ProjectFolder[];
  currentFolderId: string | null;
  excludedIds: string[];
  move(folderId: string | null): Promise<void>;
}): Promise<boolean> {
  const result = await openModal<true>(
    title,
    (close) => {
      const select = buildFolderSelect({ id: 'destination-folder', folders, selectedId: currentFolderId, excludedIds });
      return buildDialogForm({
        title,
        confirmLabel: t('Move'),
        field: buildField(t('Folder'), select),
        close,
        submit: async () => {
          await move(select.value || null);
          return true as const;
        },
      });
    },
    { size: 'narrow' },
  );
  return result === true;
}

export function buildFolderSelect({
  id,
  folders,
  selectedId,
  excludedIds = [],
}: {
  id: string;
  folders: ProjectFolder[];
  selectedId: string | null;
  excludedIds?: string[];
}): HTMLSelectElement {
  return h(
    'select',
    { id, class: 'input' },
    h('option', { value: '' }, t('No folder')),
    listFolderChoices(folders)
      .filter(({ folder }) => !excludedIds.includes(folder.id))
      .map(({ folder, depth }) =>
        h('option', { value: folder.id, selected: folder.id === selectedId }, `${DEPTH_INDENT.repeat(depth)}${folder.name}`),
      ),
  );
}

function buildField(label: string, control: HTMLInputElement | HTMLSelectElement): HTMLDivElement {
  return h('div', { class: 'field' }, h('label', { class: 'field-label', for: control.id }, label), control);
}

function buildDialogForm<Result>({
  title,
  confirmLabel,
  field,
  close,
  submit,
}: {
  title: string;
  confirmLabel: string;
  field: HTMLElement;
  close(result: Result | null): void;
  submit(): Promise<Result>;
}): HTMLFormElement {
  const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const confirmButton = buildButton(confirmLabel, () => {}, { variant: 'primary', size: 'regular', type: 'submit' });
  return h(
    'form',
    { class: 'dialog-form', onSubmit: handleSubmit },
    h('h2', { class: 'dialog-title' }, title),
    field,
    errorArea,
    h(
      'div',
      { class: 'dialog-footer' },
      buildButton(t('Cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
      confirmButton,
    ),
  );

  async function handleSubmit(event: Event): Promise<void> {
    event.preventDefault();
    confirmButton.disabled = true;
    errorArea.hidden = true;
    try {
      close(await submit());
    } catch (error) {
      errorArea.textContent = formatError(error);
      errorArea.hidden = false;
      confirmButton.disabled = false;
    }
  }
}
