import { readBranchSuggestions } from '#renderer/issues/index.ts';
import { moveProject } from '#renderer/projects/index.ts';
import { buildButton, h, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { trackLatestCall } from '#renderer/shared/latest-call.ts';
import { openModal } from '#renderer/shared/modal.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { Issue, MoveProjectResult, Project, Repository, Settings } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

export function openMoveProjectDialog({ project, settings }: { project: Project; settings: Settings }): Promise<MoveProjectResult | null> {
  const data = windowData();
  let isMoving = false;
  return openModal<MoveProjectResult>(
    text('projects.moveProject.title'),
    (close) => {
      const currentRepoId = project.repositoryId ?? settings.defaultRepositoryId;
      let selectedRepositoryId = settings.repositories.find((repository) => repository.id !== currentRepoId)?.id ?? currentRepoId;
      let isBranchEdited = false;

      const repositorySelect = h(
        'select',
        {
          id: 'move-project-repository',
          class: 'select',
          onChange: () => void handleRepositoryChanged(repositorySelect.value),
        },
        settings.repositories.map((repository) =>
          h('option', { value: repository.id, selected: repository.id === selectedRepositoryId }, formatRepositoryOption(repository)),
        ),
      );
      const branchError = h(
        'p',
        { id: 'move-project-branch-error', class: 'form-error', role: 'alert', hidden: true },
        text('errors.projects.baseBranch', { branch: getSelectedRepository().baseBranch }),
      );
      const branchHint = h(
        'p',
        { id: 'move-project-branch-hint', class: 'field-hint' },
        text('projects.newProject.branchHint', {
          base: getSelectedRepository().baseBranch,
          folder: getSelectedRepository().worktreeDir,
        }),
      );
      const branchInput = h('input', {
        id: 'move-project-branch',
        class: 'input mono',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-describedby': branchHint.id,
        onInput: () => {
          isBranchEdited = true;
          refreshSubmitButton();
        },
      });
      const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
      const cancelButton = buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' });
      const submitButton = buildButton(text('projects.moveProject.submit'), () => {}, {
        variant: 'primary',
        size: 'regular',
        type: 'submit',
        disabled: true,
      });

      const form = h(
        'form',
        { class: 'dialog-form', onSubmit: submit },
        h('h2', { class: 'dialog-title' }, text('projects.moveProject.title')),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field-label', for: 'move-project-repository' }, text('common.repository')),
          repositorySelect,
        ),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field-label', for: 'move-project-branch' }, text('projects.newProject.branch')),
          branchInput,
          branchError,
          branchHint,
        ),
        errorArea,
        h('div', { class: 'dialog-footer' }, cancelButton, submitButton),
      );

      void loadSuggestion(selectedRepositoryId);
      return form;

      async function handleRepositoryChanged(repositoryId: string): Promise<void> {
        selectedRepositoryId = repositoryId;
        updateHints();
        if (!isBranchEdited) await loadSuggestion(repositoryId);
        refreshSubmitButton();
      }

      async function loadSuggestion(repositoryId: string): Promise<void> {
        const isLatest = trackLatestCall(repositorySelect);
        const issue: Issue = { ...project.issue, labels: [], body: '', comments: [] };
        try {
          const suggestions = await readBranchSuggestions(data, issue, repositoryId);
          if (isLatest() && selectedRepositoryId === repositoryId && !isBranchEdited) {
            errorArea.hidden = true;
            branchInput.value = suggestions[project.type];
            refreshSubmitButton();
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

      function updateHints(): void {
        const repository = getSelectedRepository();
        setText(branchError, text('errors.projects.baseBranch', { branch: repository.baseBranch }));
        setText(branchHint, text('projects.newProject.branchHint', { base: repository.baseBranch, folder: repository.worktreeDir }));
      }

      function refreshSubmitButton(): void {
        const branch = branchInput.value.trim();
        const isBaseBranch = branch === getSelectedRepository().baseBranch;
        branchError.hidden = !isBaseBranch;
        branchInput.setAttribute('aria-invalid', String(isBaseBranch));
        branchInput.setAttribute('aria-describedby', isBaseBranch ? `${branchError.id} ${branchHint.id}` : branchHint.id);
        submitButton.disabled = isMoving || !branch || isBaseBranch;
      }

      function setMovingState(moving: boolean): void {
        isMoving = moving;
        repositorySelect.disabled = moving;
        branchInput.disabled = moving;
        cancelButton.disabled = moving;
        form.setAttribute('aria-busy', String(moving));
        refreshSubmitButton();
      }

      async function submit(event: Event): Promise<void> {
        event.preventDefault();
        const branch = branchInput.value.trim();
        if (isMoving || !branch) return;
        setMovingState(true);
        setText(submitButton, text('projects.moveProject.moving'));
        errorArea.hidden = true;
        try {
          const result = await moveProject(data, project.id, { repositoryId: selectedRepositoryId, branch });
          isMoving = false;
          close(result);
        } catch (error) {
          showError(formatError(error));
          setText(submitButton, text('projects.moveProject.submit'));
          setMovingState(false);
        }
      }

      function showError(message: ReturnType<typeof formatError>): void {
        setText(errorArea, message);
        errorArea.hidden = false;
      }
    },
    { canClose: () => !isMoving },
  );
}

function formatRepositoryOption(repository: Repository): string {
  const trimmed = repository.path.replace(/[/\\]+$/, '');
  const name = trimmed.split(/[/\\]/).filter(Boolean).at(-1) ?? repository.path;
  return `${name} (${repository.baseBranch}) — ${repository.path}`;
}
