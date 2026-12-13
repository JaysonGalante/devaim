import type { AssignedSource } from '../../shared/contract/issues.ts';
import type { IssuePreview } from '../../shared/contract/issues.ts';
import type { Project, ProjectFolder, ProjectType, ProjectTypeLabels } from '../../shared/contract/projects.ts';
import type { Settings } from '../../shared/contract/settings.ts';
import { devaim } from '../shared/api.ts';
import { buildButton, buildMutedText, buildPill, h, setChildren } from '../shared/dom.ts';
import { formatError, translateText } from '../shared/format.ts';
import { t } from '../shared/i18n.ts';
import { openModal } from '../shared/modal.ts';
import { loadModelsInto } from '../shared/model-catalog.ts';
import { createModelPicker } from '../shared/model-picker.ts';
import { buildFolderSelect } from './folder-dialogs.ts';

const PREVIEW_LENGTH = 280;

export function openNewProjectDialog({
  projectTypes,
  settings,
  folders,
  folderId,
}: {
  projectTypes: ProjectTypeLabels;
  settings: Settings;
  folders: ProjectFolder[];
  folderId: string | null;
}): Promise<Project | null> {
  return openModal<Project>(t('New project'), (close) => {
    let preview: IssuePreview | null = null;
    let selectedType: ProjectType | null = null;
    let isBranchEdited = false;

    const referenceInput = h('input', {
      id: 'issue-reference',
      class: 'input',
      type: 'text',
      autocomplete: 'off',
      placeholder: 'https://github.com/…/issues/12345, #12345 or https://trello.com/c/…',
      onInput: clearPreview,
      onKeydown: (event: KeyboardEvent) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        loadPreview();
      },
    });
    const fetchButton = buildButton(t('Fetch'), loadPreview, { size: 'regular' });
    const assignedArea = h(
      'div',
      { class: 'assigned-issues', 'aria-live': 'polite' },
      buildMutedText(t('Loading what is assigned to you…')),
    );
    const previewArea = h('div', { class: 'issue-preview', hidden: true, 'aria-live': 'polite' });
    const confluenceInput = h('input', {
      id: 'confluence-page',
      class: 'input',
      type: 'url',
      placeholder: 'https://….atlassian.net/wiki/spaces/KEY/pages/123456/Title',
    });
    const confluenceField = h(
      'div',
      { class: 'field', hidden: true },
      h('label', { class: 'field-label', for: 'confluence-page' }, t('Confluence root page (optional)')),
      confluenceInput,
    );
    const folderSelect = buildFolderSelect({ id: 'project-folder', folders, selectedId: folderId });
    const modelPicker = createModelPicker({ model: settings.defaultModel, variant: settings.defaultVariant });
    const branchInput = h('input', {
      id: 'project-branch',
      class: 'input mono',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      onInput: () => {
        isBranchEdited = true;
        refreshCreateButton();
      },
    });
    const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const createButton = buildButton(t('Create project'), () => {}, {
      variant: 'primary',
      size: 'regular',
      type: 'submit',
      disabled: true,
    });
    loadModelsInto(modelPicker);
    loadAssignedIssues();

    return h(
      'form',
      { class: 'dialog-form', onSubmit: submit },
      h('h2', { class: 'dialog-title' }, t('New project')),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, t('Assigned to you')), assignedArea),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: 'issue-reference' }, t('GitHub issue or Trello card')),
        h('div', { class: 'input-row' }, referenceInput, fetchButton),
      ),
      previewArea,
      h(
        'fieldset',
        { class: 'field' },
        h('legend', { class: 'field-label' }, t('What kind of project is it?')),
        h(
          'div',
          { class: 'type-options' },
          (Object.keys(projectTypes) as ProjectType[]).map((type) =>
            h(
              'label',
              { class: `type-option type-${type}` },
              h('input', {
                class: 'type-option-input',
                type: 'radio',
                name: 'project-type',
                value: type,
                onChange: () => selectType(type),
              }),
              h('span', { class: 'type-option-title' }, t(projectTypes[type].label)),
              h('span', { class: 'type-option-description' }, t(projectTypes[type].description)),
            ),
          ),
        ),
      ),
      confluenceField,
      folders.length > 0
        ? h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'project-folder' }, t('Folder')), folderSelect)
        : null,
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label' }, t('Agent')),
        modelPicker.element,
        h(
          'p',
          { class: 'field-hint' },
          t(
            'With “OpenCode default” and no provider connected, OpenCode uses free models that send your prompts to third parties. Connect Claude or another provider in Settings, or pick a local model.',
          ),
        ),
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: 'project-branch' }, t('Branch')),
        branchInput,
        h(
          'p',
          { class: 'field-hint' },
          t('Created from origin/{base}, in a worktree under {folder}.', { base: settings.baseBranch, folder: settings.worktreeDir }),
        ),
      ),
      errorArea,
      h(
        'div',
        { class: 'dialog-footer' },
        buildButton(t('Cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
        createButton,
      ),
    );

    async function loadAssignedIssues(): Promise<void> {
      try {
        const { github, trello } = await devaim.fetchAssignedIssues();
        setChildren(assignedArea, buildAssignedGroup(t('GitHub issues'), github), buildAssignedGroup(t('Trello cards'), trello));
      } catch (error) {
        setChildren(assignedArea, buildMutedText(formatError(error)));
      }
    }

    function buildAssignedGroup(title: string, { items, error }: AssignedSource): HTMLElement {
      return h(
        'div',
        { class: 'assigned-group' },
        h('span', { class: 'assigned-group-title' }, `${title} (${items.length})`),
        error
          ? h('p', { class: 'field-hint' }, translateText(error))
          : items.length === 0
            ? h('p', { class: 'field-hint' }, t('Nothing assigned to you.'))
            : h(
                'ul',
                { class: 'assigned-list' },
                items.map((item) =>
                  h(
                    'li',
                    {},
                    h(
                      'button',
                      {
                        class: 'assigned-item',
                        type: 'button',
                        onClick: () => {
                          referenceInput.value = item.reference;
                          loadPreview();
                        },
                      },
                      h('span', { class: 'assigned-item-title' }, item.title),
                      h('span', { class: 'muted' }, item.context),
                    ),
                  ),
                ),
              ),
      );
    }

    function selectType(type: ProjectType): void {
      selectedType = type;
      confluenceField.hidden = type !== 'dri';
      if (preview && !isBranchEdited) branchInput.value = preview.branchSuggestions[type];
      refreshCreateButton();
    }

    async function loadPreview(): Promise<void> {
      const reference = referenceInput.value.trim();
      if (!reference) return;
      fetchButton.disabled = true;
      fetchButton.textContent = t('Fetching…');
      errorArea.hidden = true;
      try {
        preview = await devaim.fetchIssuePreview(reference);
        renderPreview(preview);
        if (selectedType && !isBranchEdited) branchInput.value = preview.branchSuggestions[selectedType];
      } catch (error) {
        clearPreview();
        showError(formatError(error));
      } finally {
        fetchButton.disabled = false;
        fetchButton.textContent = t('Fetch');
        refreshCreateButton();
      }
    }

    function renderPreview({ issue }: IssuePreview): void {
      const excerpt = issue.body.replace(/\s+/g, ' ').trim();
      setChildren(
        previewArea,
        h('div', { class: 'issue-preview-source' }, issue.source === 'github' ? `GitHub #${issue.number}` : t('Trello card')),
        h('div', { class: 'issue-preview-title' }, issue.title),
        issue.labels.length > 0
          ? h(
              'div',
              { class: 'label-row' },
              issue.labels.map((label) => buildPill(label)),
            )
          : null,
        excerpt ? buildMutedText(excerpt.length > PREVIEW_LENGTH ? `${excerpt.slice(0, PREVIEW_LENGTH)}…` : excerpt) : null,
      );
      previewArea.hidden = false;
    }

    function clearPreview(): void {
      preview = null;
      previewArea.hidden = true;
      refreshCreateButton();
    }

    function refreshCreateButton(): void {
      createButton.disabled = !preview || !selectedType || !branchInput.value.trim();
    }

    async function submit(event: Event): Promise<void> {
      event.preventDefault();
      if (!preview || !selectedType) return;
      createButton.disabled = true;
      createButton.textContent = t('Creating the worktree…');
      errorArea.hidden = true;
      try {
        close(
          await devaim.createProject({
            issue: preview.issue,
            type: selectedType,
            branch: branchInput.value.trim(),
            ...modelPicker.getValue(),
            confluencePageUrl: confluenceInput.value,
            folderId: folderSelect.value || null,
          }),
        );
      } catch (error) {
        showError(formatError(error));
        createButton.textContent = t('Create project');
        refreshCreateButton();
      }
    }

    function showError(message: string): void {
      errorArea.textContent = message;
      errorArea.hidden = false;
    }
  });
}
