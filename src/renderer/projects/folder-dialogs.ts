import { type Child, buildButton, h } from '#renderer/shared/dom.ts';
import { formatError, translateText } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { openModal } from '#renderer/shared/modal.ts';
import type { ProjectDeletionFailure, ProjectFolder } from '#shared/contract';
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

export async function openUndeletedProjectsDialog(failures: ProjectDeletionFailure[]): Promise<void> {
  const [summaryId, listId, stoppedId] = ['deletion-summary', 'deletion-failures', 'deletion-stopped'];
  await openMessageDialog(
    t(failures.length === 1 ? '1 project was not deleted' : '{count} projects were not deleted', { count: failures.length }),
    [
      h(
        'p',
        { id: summaryId },
        t(
          'devaim deleted everything else. The folders that still hold a project stay, so that you can delete them again once the cause is fixed.',
        ),
      ),
      h(
        'ul',
        { id: listId, class: 'deletion-failures' },
        failures.map((failure) =>
          h(
            'li',
            { class: 'deletion-failure' },
            h('strong', {}, failure.name),
            failure.explanation ? h('p', {}, translateText(failure.explanation)) : null,
            h('p', { class: 'deletion-failure-error' }, translateText(failure.error)),
          ),
        ),
      ),
      h(
        'p',
        { id: stoppedId },
        t(
          failures.length === 1
            ? 'The agent and the terminals of this project were stopped.'
            : 'The agents and the terminals of these projects were stopped.',
        ),
      ),
    ],
    { describedBy: [summaryId, listId, stoppedId] },
  );
}

export async function openFolderDeletionErrorDialog(error: unknown): Promise<void> {
  const errorId = 'deletion-error';
  await openMessageDialog(t('The folder was not deleted'), [h('p', { id: errorId }, formatError(error))], { describedBy: [errorId] });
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

function openMessageDialog(title: string, content: Child[], { describedBy }: { describedBy: string[] }): Promise<null> {
  return openModal<never>(
    title,
    (close) =>
      h(
        'div',
        { class: 'dialog-form' },
        h('h2', { class: 'dialog-title' }, title),
        content,
        h(
          'div',
          { class: 'dialog-footer' },
          buildButton(t('Close'), () => close(null), { variant: 'primary', size: 'regular' }),
        ),
      ),
    { size: 'narrow', describedBy },
  );
}
