import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildCard, buildMutedText, buildPill, h, setChildren } from '#renderer/shared/dom.ts';
import { formatError, formatRelativeTime, translateText } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { CoreSkillView, ProjectType, ProjectTypeLabels, SkillSource, SkillSync, SkillUsage } from '#shared/contract';
import { decodeErrorMessage } from '#shared/errors.ts';

const SOURCE_KINDS: Array<{ kind: SkillSource['kind']; label: string }> = [
  { kind: 'repository', label: "The project's repository" },
  { kind: 'github', label: 'A GitHub repository' },
  { kind: 'plugin', label: 'A Claude Code plugin' },
];
const TYPE_HINTS: Record<ProjectType, string> = {
  bug: 'The brief asks the agent to investigate with the skills turned on.',
  dri: 'The brief asks the agent to use the skills turned on.',
  feature: 'The skills used for the brief go in the brief. Each skill used as a review runs in the Review tab.',
  free: 'The brief asks the agent to use the skills turned on.',
};
const USAGE_LABELS: Record<SkillUsage, string> = { review: 'As a review', brief: 'For the brief' };
const USAGE_HINTS: Record<SkillUsage, string> = { review: 'Used as a review', brief: 'Used for the brief' };
const SHORT_COMMIT_LENGTH = 7;

interface TypeCard {
  element: HTMLElement;
  renderSkills(skills: CoreSkillView[]): void;
}

export function createSkillsSection({ projectTypes }: { projectTypes: ProjectTypeLabels }): Panel {
  const status = h('p', { class: 'field-hint', role: 'status' });
  const syncButton = buildButton(t('Sync now'), syncNow);
  const cards = new Map((Object.keys(projectTypes) as ProjectType[]).map((projectType) => [projectType, createTypeCard(projectType)]));
  const element = h(
    'div',
    { class: 'settings-section' },
    h('div', { class: 'card-header' }, h('h2', { class: 'settings-section-title' }, t('Skills')), syncButton),
    h(
      'p',
      { class: 'muted' },
      t('The core skills devaim gives the agents, for each project type. devaim checks the skills from GitHub at start and every 6 hours.'),
    ),
    h(
      'p',
      { class: 'field-hint' },
      t('Here, devaim looks for the repository skills in the main clone. Each project uses the ones of its own worktree.'),
    ),
    status,
    h(
      'div',
      { class: 'settings-cards' },
      [...cards.values()].map((card) => card.element),
    ),
  );
  devaim.onCoreSkillsSynced(() => {
    if (element.isConnected) void refresh();
  });
  return { element, onShow: refresh };

  async function refresh(): Promise<void> {
    try {
      renderAllSkills(await devaim.listCoreSkills());
    } catch (error) {
      status.textContent = formatError(error);
    }
  }

  function renderAllSkills(skills: CoreSkillView[]): void {
    for (const [projectType, card] of cards) card.renderSkills(skills.filter((skill) => skill.projectType === projectType));
  }

  async function syncNow(): Promise<void> {
    syncButton.disabled = true;
    status.textContent = t('Checking the skills from GitHub…');
    try {
      const skills = await devaim.syncCoreSkills();
      renderAllSkills(skills);
      status.textContent = describeSyncResult(skills);
    } catch (error) {
      status.textContent = formatError(error);
    } finally {
      syncButton.disabled = false;
    }
  }

  function createTypeCard(projectType: ProjectType): TypeCard {
    const typeLabel = t(projectTypes[projectType].label);
    const list = h('div', { class: 'skill-list-area' });
    const addForm = createAddForm(projectType, typeLabel);
    const element = buildCard({ title: typeLabel }, h('p', { class: 'field-hint' }, t(TYPE_HINTS[projectType])), list, addForm);
    return { element, renderSkills };

    function renderSkills(skills: CoreSkillView[]): void {
      setChildren(
        list,
        skills.length === 0
          ? buildMutedText(t('No skill yet.'))
          : h(
              'ul',
              { class: 'skill-list', 'aria-label': t('Skills of {type}', { type: typeLabel }) },
              skills.map((skill, index) => buildSkillRow(skill, index)),
            ),
      );
    }

    function buildSkillRow(skill: CoreSkillView, index: number): HTMLElement {
      return h(
        'li',
        { class: 'skill-row' },
        h(
          'span',
          { class: 'skill-text' },
          h(
            'span',
            { class: 'skill-heading' },
            h('span', { class: 'skill-name mono' }, skill.name),
            skill.isBuiltIn ? buildPill(t('Built-in'), 'neutral') : null,
          ),
          projectType === 'feature' ? h('span', { class: 'field-hint' }, t(USAGE_HINTS[skill.usage])) : null,
          h('span', { class: 'field-hint' }, describeSource(skill.source)),
          skill.isEnabled && !skill.isFound ? buildNotFoundHint(skill.source) : null,
          skill.isEnabled && skill.sync ? buildSyncLines(skill, skill.sync) : null,
        ),
        skill.isEnabled ? buildFoundPill(skill) : null,
        h('span', { class: 'skill-action' }, skill.isBuiltIn ? buildEnabledSwitch(skill) : buildRemoveButton(skill, index)),
      );
    }

    function buildEnabledSwitch(skill: CoreSkillView): HTMLInputElement {
      return h('input', {
        class: 'switch',
        type: 'checkbox',
        role: 'switch',
        checked: skill.isEnabled,
        'aria-label': t('Use the {name} skill', { name: skill.name }),
        onChange: async (event: Event) => {
          const toggle = event.target as HTMLInputElement;
          const row = toggle.closest('.skill-row');
          toggle.disabled = true;
          row?.setAttribute('aria-busy', 'true');
          try {
            renderAllSkills(await devaim.setCoreSkillEnabled(skill.id, toggle.checked));
            list.querySelector<HTMLInputElement>(`[aria-label="${toggle.getAttribute('aria-label')}"]`)?.focus();
          } catch (error) {
            toggle.checked = !toggle.checked;
            toggle.disabled = false;
            row?.removeAttribute('aria-busy');
            status.textContent = formatError(error);
          }
        },
      });
    }

    function buildRemoveButton(skill: CoreSkillView, index: number): HTMLButtonElement {
      return buildButton(t('Remove'), () => removeSkill(skill, index), {
        variant: 'danger-quiet',
        ariaLabel: t('Remove the {name} skill', { name: skill.name }),
      });
    }

    async function removeSkill(skill: CoreSkillView, index: number): Promise<void> {
      try {
        renderAllSkills(await devaim.removeCoreSkill(skill.id));
        const rowControls = list.querySelectorAll<HTMLElement>('.skill-row .button-danger-quiet, .skill-row .switch');
        (rowControls[Math.min(index, rowControls.length - 1)] ?? addForm.querySelector('summary'))?.focus();
      } catch (error) {
        status.textContent = formatError(error);
      }
    }
  }

  function createAddForm(projectType: ProjectType, typeLabel: string): HTMLDetailsElement {
    const idPrefix = `skill-${projectType}`;
    const nameInput = buildTextInput(`${idPrefix}-name`, 'bug-triage');
    const usageSelect = h(
      'select',
      { id: `${idPrefix}-usage`, class: 'select' },
      (['review', 'brief'] as const).map((usage) => h('option', { value: usage }, t(USAGE_LABELS[usage]))),
    );
    const sourceSelect = h(
      'select',
      { id: `${idPrefix}-source`, class: 'select', onChange: showSourceFields },
      SOURCE_KINDS.map(({ kind, label }) => h('option', { value: kind }, t(label))),
    );
    const repoInput = buildTextInput(`${idPrefix}-repo`, 'acme/app');
    const refInput = buildTextInput(`${idPrefix}-ref`, 'dev');
    const folderInput = buildTextInput(`${idPrefix}-folder`, '');
    const folderHint = h('span', { id: `${idPrefix}-folder-hint`, class: 'field-hint' });
    folderInput.setAttribute('aria-describedby', folderHint.id);
    const githubFields = h(
      'div',
      { class: 'skill-form-row' },
      buildField(t('Repository'), repoInput),
      buildField(t('Branch'), refInput, t('Leave it empty for the default branch.')),
    );
    const folderField = h(
      'div',
      { class: 'field' },
      h('label', { class: 'field-label', for: folderInput.id }, t('Folder')),
      folderInput,
      folderHint,
    );
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const addButton = buildButton(t('Add'), () => {}, { type: 'submit', ariaLabel: t('Add a skill to {type}', { type: typeLabel }) });
    nameInput.addEventListener('input', showSourceFields);
    const details = h(
      'details',
      { class: 'skill-add' },
      h('summary', { class: 'skill-add-summary' }, t('Add a skill')),
      h(
        'form',
        { class: 'skill-form', 'aria-label': t('Add a skill to {type}', { type: typeLabel }), onSubmit: submit },
        h(
          'div',
          { class: 'skill-form-row' },
          buildField(t('Name'), nameInput, t('Lowercase letters, digits and dashes.')),
          buildField(t('Source'), sourceSelect),
          projectType === 'feature' ? buildField(t('Use as'), usageSelect) : null,
        ),
        githubFields,
        folderField,
        error,
        addButton,
      ),
    );
    showSourceFields();
    return details;

    function showSourceFields(): void {
      const kind = sourceSelect.value as SkillSource['kind'];
      const skillName = nameInput.value.trim() || 'bug-triage';
      githubFields.hidden = kind !== 'github';
      folderField.hidden = kind === 'plugin';
      folderInput.placeholder = kind === 'github' ? `skills/${skillName}` : `.claude/skills/${skillName}`;
      folderHint.textContent =
        kind === 'github'
          ? t('The folder that holds SKILL.md.')
          : t('Leave it empty for {folder}.', { folder: `.claude/skills/${skillName}` });
    }

    async function submit(event: Event): Promise<void> {
      event.preventDefault();
      error.hidden = true;
      addButton.disabled = true;
      try {
        const skills = await devaim.addCoreSkill({
          projectType,
          name: nameInput.value.trim(),
          source: buildSource(sourceSelect.value as SkillSource['kind']),
          usage: usageSelect.value as SkillUsage,
        });
        renderAllSkills(skills);
        for (const input of [nameInput, repoInput, refInput, folderInput]) input.value = '';
        showSourceFields();
        nameInput.focus();
      } catch (addError) {
        error.textContent = formatError(addError);
        error.hidden = false;
      } finally {
        addButton.disabled = false;
      }
    }

    function buildSource(kind: SkillSource['kind']): SkillSource {
      if (kind === 'github') return { kind, repo: repoInput.value, ref: refInput.value, path: folderInput.value };
      if (kind === 'repository') return { kind, path: folderInput.value };
      return { kind };
    }
  }
}

function buildFoundPill(skill: CoreSkillView): HTMLSpanElement {
  return skill.isFound ? buildPill(t('Found'), 'success') : buildPill(t('Not found'), 'warning');
}

function describeSource(source: SkillSource): string {
  if (source.kind === 'github') {
    return source.ref
      ? t('GitHub: {repo}, {ref}, {folder}', { repo: source.repo, ref: source.ref, folder: source.path })
      : t('GitHub: {repo}, default branch, {folder}', { repo: source.repo, folder: source.path });
  }
  if (source.kind === 'repository') return t("The project's repository: {folder}", { folder: source.path });
  return t('A Claude Code plugin');
}

function buildNotFoundHint(source: SkillSource): HTMLElement | null {
  if (source.kind === 'plugin') return h('span', { class: 'field-hint' }, t('Install the Claude Code plugin that holds it.'));
  if (source.kind === 'repository') return h('span', { class: 'field-hint' }, t('The main clone has no SKILL.md in this folder.'));
  return null;
}

function buildSyncLines(skill: CoreSkillView, sync: SkillSync): HTMLElement[] {
  const time = formatRelativeTime(sync.checkedAt);
  const checkLine = h(
    'span',
    { class: 'field-hint' },
    sync.commit
      ? t('Commit {commit}, checked {time}', { commit: sync.commit.slice(0, SHORT_COMMIT_LENGTH), time })
      : t('Checked {time}', { time }),
  );
  if (!sync.errorMessage) return [checkLine];
  const message = translateText(decodeErrorMessage(sync.errorMessage));
  const errorLine = h('span', { class: 'form-error' }, t('Last check failed: {message}', { message }));
  const fallbackLine =
    skill.isBuiltIn && skill.isFound && !sync.commit
      ? h('span', { class: 'field-hint' }, t('devaim uses the copy shipped with the app.'))
      : null;
  return fallbackLine ? [checkLine, errorLine, fallbackLine] : [checkLine, errorLine];
}

function describeSyncResult(skills: CoreSkillView[]): string {
  const githubSkills = skills.filter((skill) => skill.source.kind === 'github' && skill.isEnabled);
  if (githubSkills.length === 0) return t('No skill comes from GitHub.');
  const failedCount = githubSkills.filter((skill) => skill.sync?.errorMessage).length;
  return failedCount > 0
    ? t('The check failed for {count} of the skills from GitHub.', { count: failedCount })
    : t('The skills from GitHub are up to date.');
}

function buildTextInput(id: string, placeholder: string): HTMLInputElement {
  return h('input', { id, class: 'input mono', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder });
}

function buildField(label: string, control: HTMLInputElement | HTMLSelectElement, hint?: string): HTMLDivElement {
  const hintId = `${control.id}-hint`;
  if (hint) control.setAttribute('aria-describedby', hintId);
  return h(
    'div',
    { class: 'field' },
    h('label', { class: 'field-label', for: control.id }, label),
    control,
    hint ? h('span', { id: hintId, class: 'field-hint' }, hint) : null,
  );
}
