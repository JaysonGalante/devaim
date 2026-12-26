import { readAssignedIssues, readBranchSuggestions, readIssuePreview, readTitlePreview } from '#renderer/issues/index.ts';
import { createProject, listFolderOptions } from '#renderer/projects/index.ts';
import { buildButton, buildMutedText, buildPill, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { trackLatestCall } from '#renderer/shared/latest-call.ts';
import { openModal } from '#renderer/shared/modal.ts';
import { loadModelsInto } from '#renderer/shared/model-catalog.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type {
  AssignedSource,
  Issue,
  IssuePreview,
  Project,
  ProjectFolder,
  ProjectType,
  ProjectTypeLabels,
  Repository,
  Settings,
} from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

const PREVIEW_LENGTH = 280;
const TITLE_ONLY_TYPE: ProjectType = 'free';

type StartingPoint = 'issue' | 'title';

export async function openNewProjectDialog({
  projectTypes,
  settings,
  folders,
  folderId,
  onOpenRepositories,
}: {
  projectTypes: ProjectTypeLabels;
  settings: Settings;
  folders: ProjectFolder[];
  folderId: string | null;
  onOpenRepositories?: () => void;
}): Promise<Project | null> {
  const data = windowData();
  let shouldOpenRepositories = false;
  const project = await openModal<Project>(text('common.newProject'), (close) => {
    let preview: IssuePreview | null = null;
    let selectedType: ProjectType | null = null;
    let selectedRepositoryId = settings.defaultRepositoryId;
    let isBranchEdited = false;
    let startingPoint: StartingPoint = 'issue';
    let keptIssuePreview: IssuePreview | null = null;
    let keptIssueType: ProjectType | null = null;
    let keptIssueRepositoryId: string | null = null;

    const issueStartInput = h('input', {
      type: 'radio',
      name: 'project-start',
      value: 'issue',
      checked: true,
      onChange: () => selectStartingPoint('issue'),
    });
    const titleStartInput = h('input', {
      type: 'radio',
      name: 'project-start',
      value: 'title',
      onChange: () => selectStartingPoint('title'),
    });
    const referenceInput = h('input', {
      id: 'issue-reference',
      class: 'input',
      type: 'text',
      autocomplete: 'off',
      placeholder: text('projects.newProject.issuePlaceholder'),
      onInput: clearPreview,
      onKeydown: (event: KeyboardEvent) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        loadPreview();
      },
    });
    const fetchButton = buildButton(text('projects.newProject.fetch'), loadPreview, { size: 'regular' });
    const assignedArea = h(
      'div',
      { class: 'assigned-issues', 'aria-live': 'polite' },
      buildMutedText(text('projects.newProject.loadingAssigned')),
    );
    const assignedField = h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, text('projects.newProject.assignedToYou')),
      assignedArea,
    );
    const referenceField = h(
      'div',
      { class: 'field' },
      h('label', { class: 'field-label', for: 'issue-reference' }, text('projects.newProject.issue')),
      h('div', { class: 'input-row' }, referenceInput, fetchButton),
    );
    const titleInput = h('input', {
      id: 'project-title',
      class: 'input',
      type: 'text',
      autocomplete: 'off',
      placeholder: text('projects.newProject.titlePlaceholder'),
      'aria-describedby': 'project-title-hint',
      onInput: loadTitlePreview,
      onKeydown: (event: KeyboardEvent) => {
        if (event.key === 'Enter') event.preventDefault();
      },
    });
    const titleField = h(
      'div',
      { class: 'field', hidden: true },
      h('label', { class: 'field-label', for: 'project-title' }, text('projects.newProject.projectTitle')),
      titleInput,
      h('p', { id: 'project-title-hint', class: 'field-hint' }, text('projects.newProject.titleOnlyHint')),
    );
    const typeInputs = new Map(
      (Object.keys(projectTypes) as ProjectType[]).map((type) => [
        type,
        h('input', { class: 'type-option-input', type: 'radio', name: 'project-type', value: type, onChange: () => selectType(type) }),
      ]),
    );
    const typeHint = h(
      'p',
      { id: 'project-type-hint', class: 'field-hint', hidden: true },
      text('projects.newProject.otherTypesNeedIssue'),
    );
    const typeFieldset = h(
      'fieldset',
      { class: 'field' },
      h('legend', { class: 'field-label' }, text('projects.newProject.typeLegend')),
      h(
        'div',
        { class: 'type-options' },
        [...typeInputs].map(([type, input]) =>
          h(
            'label',
            { class: `type-option type-${type}` },
            input,
            h('span', { class: 'type-option-title' }, text(projectTypes[type].label)),
            h('span', { class: 'type-option-description' }, text(projectTypes[type].description)),
          ),
        ),
      ),
      typeHint,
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
      h('label', { class: 'field-label', for: 'confluence-page' }, text('projects.newProject.confluencePage')),
      confluenceInput,
    );
    const folderSelect = h(
      'select',
      { id: 'project-folder', class: 'input' },
      listFolderOptions(folders).map(({ value, label }) => h('option', { value, selected: value === folderId }, label)),
    );
    const repositorySelect = h(
      'select',
      {
        id: 'project-repository',
        class: 'select',
        onChange: () => void handleRepositoryChanged(repositorySelect.value),
      },
      settings.repositories.map((repository) =>
        h('option', { value: repository.id, selected: repository.id === selectedRepositoryId }, formatRepositoryOption(repository)),
      ),
    );
    const unmatchedRepoHint = h('p', { id: 'project-unmatched-repo-hint', class: 'field-hint', role: 'status', hidden: true });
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
    const branchError = h(
      'p',
      { id: 'project-branch-error', class: 'form-error', hidden: true },
      text('errors.projects.baseBranch', { branch: getSelectedRepository().baseBranch }),
    );
    const branchHint = h(
      'p',
      { class: 'field-hint' },
      text('projects.newProject.branchHint', {
        base: getSelectedRepository().baseBranch,
        folder: getSelectedRepository().worktreeDir,
      }),
    );
    const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const createButton = buildButton(text('projects.newProject.create'), () => {}, {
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
      h('h2', { class: 'dialog-title' }, text('common.newProject')),
      h(
        'fieldset',
        { class: 'field' },
        h('legend', { class: 'field-label' }, text('projects.newProject.startFrom')),
        h(
          'div',
          { class: 'radio-row' },
          h('label', { class: 'radio-option' }, issueStartInput, text('projects.newProject.issueOrCard')),
          h('label', { class: 'radio-option' }, titleStartInput, text('projects.newProject.titleOnly')),
        ),
      ),
      assignedField,
      referenceField,
      titleField,
      previewArea,
      typeFieldset,
      confluenceField,
      folders.length > 0
        ? h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'project-folder' }, text('common.folder')), folderSelect)
        : null,
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label' }, text('common.agent')),
        modelPicker.element,
        h('p', { class: 'field-hint' }, text('projects.newProject.defaultModelWarning')),
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: 'project-repository' }, text('common.repository')),
        repositorySelect,
        unmatchedRepoHint,
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: 'project-branch' }, text('projects.newProject.branch')),
        branchInput,
        branchError,
        branchHint,
      ),
      errorArea,
      h(
        'div',
        { class: 'dialog-footer' },
        buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
        createButton,
      ),
    );

    async function loadAssignedIssues(): Promise<void> {
      try {
        const { github, trello } = await readAssignedIssues(data);
        setChildren(
          assignedArea,
          buildAssignedGroup(text('projects.newProject.githubIssues'), github),
          buildAssignedGroup(text('projects.newProject.trelloCards'), trello),
        );
      } catch (error) {
        setChildren(assignedArea, buildMutedText(formatError(error)));
      }
    }

    function buildAssignedGroup(title: Text | string, { items, error }: AssignedSource): HTMLElement {
      return h(
        'div',
        { class: 'assigned-group' },
        h('span', { class: 'assigned-group-title' }, title, ` (${items.length})`),
        error
          ? h('p', { class: 'field-hint' }, error)
          : items.length === 0
            ? h('p', { class: 'field-hint' }, text('projects.newProject.nothingAssigned'))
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

    function selectStartingPoint(nextStartingPoint: StartingPoint): void {
      if (nextStartingPoint === 'title') keepIssueChoice();
      startingPoint = nextStartingPoint;
      const isTitleOnly = startingPoint === 'title';
      assignedField.hidden = isTitleOnly;
      referenceField.hidden = isTitleOnly;
      titleField.hidden = !isTitleOnly;
      typeHint.hidden = !isTitleOnly;
      if (isTitleOnly) typeFieldset.setAttribute('aria-describedby', typeHint.id);
      else typeFieldset.removeAttribute('aria-describedby');
      for (const [type, input] of typeInputs) input.disabled = isTitleOnly && type !== TITLE_ONLY_TYPE;
      errorArea.hidden = true;
      clearPreview();
      if (isTitleOnly) {
        checkTypeOption(TITLE_ONLY_TYPE);
        void loadTitlePreview();
      } else {
        restoreIssueChoice();
      }
    }

    function keepIssueChoice(): void {
      keptIssuePreview = preview;
      keptIssueType = selectedType;
      keptIssueRepositoryId = selectedRepositoryId;
    }

    function restoreIssueChoice(): void {
      checkTypeOption(keptIssueType);
      if (keptIssuePreview) {
        const needsSuggestionRefresh = keptIssueRepositoryId !== selectedRepositoryId;
        showPreview(keptIssuePreview);
        if (needsSuggestionRefresh) void refreshBranchSuggestions(selectedRepositoryId);
      } else {
        void loadPreview();
      }
    }

    function checkTypeOption(type: ProjectType | null): void {
      for (const [optionType, input] of typeInputs) input.checked = optionType === type;
      selectType(type);
    }

    function selectType(type: ProjectType | null): void {
      selectedType = type;
      confluenceField.hidden = type !== 'dri';
      if (preview && type && !isBranchEdited) branchInput.value = preview.branchSuggestions[type];
      refreshCreateButton();
    }

    async function loadTitlePreview(): Promise<void> {
      const title = titleInput.value.trim();
      errorArea.hidden = true;
      if (!title) {
        clearPreview();
        return;
      }
      const isLatest = trackLatestCall(titleInput);
      const requestedRepositoryId = selectedRepositoryId;
      try {
        const titlePreview = await readTitlePreview(data, title, requestedRepositoryId);
        if (
          isLatest() &&
          startingPoint === 'title' &&
          titleInput.value.trim() === title &&
          selectedRepositoryId === requestedRepositoryId
        ) {
          applyPreview(titlePreview);
        }
      } catch (error) {
        if (!isLatest()) return;
        clearPreview();
        showError(formatError(error));
      }
    }

    async function loadPreview(): Promise<void> {
      const reference = referenceInput.value.trim();
      if (!reference) return;
      const isLatest = trackLatestCall(referenceInput);
      const requestedRepositoryId = selectedRepositoryId;
      fetchButton.disabled = true;
      setText(fetchButton, text('projects.newProject.fetching'));
      errorArea.hidden = true;
      try {
        const issuePreview = await readIssuePreview(data, reference, requestedRepositoryId);
        if (isLatest() && startingPoint === 'issue' && referenceInput.value.trim() === reference) showPreview(issuePreview);
      } catch (error) {
        if (isLatest() && startingPoint === 'issue') {
          clearPreview();
          showError(formatError(error));
        }
      } finally {
        if (isLatest()) {
          fetchButton.disabled = false;
          setText(fetchButton, text('projects.newProject.fetch'));
          refreshCreateButton();
        }
      }
    }

    function showPreview(nextPreview: IssuePreview): void {
      renderPreview(nextPreview);
      applyPreview(nextPreview);
    }

    function applyPreview(nextPreview: IssuePreview): void {
      preview = nextPreview;
      if (nextPreview.matchedRepositoryId) {
        selectedRepositoryId = nextPreview.matchedRepositoryId;
        repositorySelect.value = selectedRepositoryId;
        updateRepositoryHints();
      }
      renderUnmatchedRepoHint(nextPreview.unmatchedGithubRepo);
      if (selectedType && !isBranchEdited) branchInput.value = nextPreview.branchSuggestions[selectedType];
      refreshCreateButton();
    }

    async function handleRepositoryChanged(repositoryId: string): Promise<void> {
      selectedRepositoryId = repositoryId;
      updateRepositoryHints();
      await refreshBranchSuggestions(repositoryId);
      refreshCreateButton();
    }

    async function refreshBranchSuggestions(repositoryId: string): Promise<void> {
      if (!preview || isBranchEdited) return;
      const isLatest = trackLatestCall(repositorySelect);
      const currentIssue = preview.issue;
      try {
        const branchSuggestions = await readBranchSuggestions(data, currentIssue, repositoryId);
        if (isLatest() && preview?.issue === currentIssue && selectedRepositoryId === repositoryId) {
          preview = { ...preview, branchSuggestions };
          if (selectedType && !isBranchEdited) branchInput.value = branchSuggestions[selectedType];
        }
      } catch (error) {
        if (isLatest()) showError(formatError(error));
      }
    }

    function getSelectedRepository(): Repository {
      return (
        settings.repositories.find((repository) => repository.id === selectedRepositoryId) ??
        settings.repositories.find((repository) => repository.id === settings.defaultRepositoryId) ??
        settings.repositories[0]!
      );
    }

    function updateRepositoryHints(): void {
      const repository = getSelectedRepository();
      setText(branchError, text('errors.projects.baseBranch', { branch: repository.baseBranch }));
      setText(branchHint, text('projects.newProject.branchHint', { base: repository.baseBranch, folder: repository.worktreeDir }));
    }

    function renderUnmatchedRepoHint(githubRepo: string | null): void {
      if (!githubRepo) {
        unmatchedRepoHint.hidden = true;
        repositorySelect.removeAttribute('aria-describedby');
        return;
      }
      setChildren(
        unmatchedRepoHint,
        text('projects.newProject.unmatchedRepoHint', { repo: githubRepo }),
        onOpenRepositories
          ? [
              ' ',
              h(
                'button',
                {
                  class: 'link-button',
                  type: 'button',
                  onClick: () => {
                    shouldOpenRepositories = true;
                    close(null);
                  },
                },
                text('projects.newProject.openRepositoriesSettings'),
              ),
            ]
          : null,
      );
      unmatchedRepoHint.hidden = false;
      repositorySelect.setAttribute('aria-describedby', unmatchedRepoHint.id);
    }

    function renderPreview({ issue }: IssuePreview): void {
      const excerpt = issue.body.replace(/\s+/g, ' ').trim();
      setChildren(
        previewArea,
        h('div', { class: 'issue-preview-source' }, formatPreviewSource(issue)),
        h('div', { class: 'issue-preview-title', role: 'heading', 'aria-level': '3' }, issue.title),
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
      unmatchedRepoHint.hidden = true;
      repositorySelect.removeAttribute('aria-describedby');
      refreshCreateButton();
    }

    function refreshCreateButton(): void {
      const branch = branchInput.value.trim();
      const isBaseBranch = branch === getSelectedRepository().baseBranch;
      showBranchError(isBaseBranch);
      createButton.disabled = !preview || !selectedType || !branch || isBaseBranch;
    }

    function showBranchError(isShown: boolean): void {
      branchError.hidden = !isShown;
      branchInput.setAttribute('aria-invalid', String(isShown));
      if (isShown) branchInput.setAttribute('aria-describedby', branchError.id);
      else branchInput.removeAttribute('aria-describedby');
    }

    async function submit(event: Event): Promise<void> {
      event.preventDefault();
      if (!preview || !selectedType) return;
      createButton.disabled = true;
      setText(createButton, text('projects.newProject.creating'));
      errorArea.hidden = true;
      try {
        close(
          await createProject(data, {
            issue: preview.issue,
            type: selectedType,
            repositoryId: selectedRepositoryId,
            branch: branchInput.value.trim(),
            ...modelPicker.getValue(),
            confluencePageUrl: confluenceInput.value,
            folderId: folderSelect.value || null,
          }),
        );
      } catch (error) {
        showError(formatError(error));
        setText(createButton, text('projects.newProject.create'));
        refreshCreateButton();
      }
    }

    function showError(message: Text | string): void {
      setText(errorArea, message);
      errorArea.hidden = false;
    }
  });
  if (shouldOpenRepositories) onOpenRepositories?.();
  return project;
}

function formatPreviewSource(issue: Issue): Text | string {
  return issue.source === 'github' ? `GitHub #${issue.number}` : text('projects.newProject.trelloCard');
}

function formatRepositoryOption(repository: Repository): string {
  const trimmed = repository.path.replace(/[/\\]+$/, '');
  const name = trimmed.split(/[/\\]/).filter(Boolean).at(-1) ?? repository.path;
  return `${name} (${repository.baseBranch}) — ${repository.path}`;
}
