import { buildButton, buildCard, buildMutedText, buildPill, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError, formatRelativeTime } from '#renderer/shared/format.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import { addCoreSkill, readCoreSkills, removeCoreSkill, setCoreSkillEnabled, syncCoreSkills } from '#renderer/skills/index.ts';
import type { CoreSkillView, ProjectType, ProjectTypeLabels, SkillSource, SkillSync, SkillUsage } from '#shared/contract';
import { decodeErrorMessage } from '#shared/errors.ts';
import { type MessageKey, type Text, text } from '#shared/i18n/text.ts';

const SOURCE_KINDS: Array<{ kind: SkillSource['kind']; label: MessageKey }> = [
  { kind: 'repository', label: 'settings.skills.repositoryKind' },
  { kind: 'github', label: 'settings.skills.githubKind' },
  { kind: 'plugin', label: 'settings.skills.pluginSource' },
];
const TYPE_HINTS: Record<ProjectType, MessageKey> = {
  bug: 'settings.skills.bugHint',
  dri: 'settings.skills.driHint',
  feature: 'settings.skills.featureHint',
  free: 'settings.skills.freeHint',
};
const USAGE_LABELS: Record<SkillUsage, MessageKey> = { review: 'settings.skills.asReview', brief: 'settings.skills.forBrief' };
const USAGE_HINTS: Record<SkillUsage, MessageKey> = { review: 'settings.skills.usedAsReview', brief: 'settings.skills.usedForBrief' };
const SHORT_COMMIT_LENGTH = 7;

interface TypeCard {
  element: HTMLElement;
  renderSkills(skills: CoreSkillView[]): void;
}

export function createSkillsSection({ projectTypes }: { projectTypes: ProjectTypeLabels }): Panel {
  const data = windowData();
  const status = h('p', { class: 'field-hint', role: 'status' });
  const syncButton = buildButton(text('settings.skills.syncNow'), syncNow);
  const cards = new Map((Object.keys(projectTypes) as ProjectType[]).map((projectType) => [projectType, createTypeCard(projectType)]));
  const element = h(
    'div',
    { class: 'settings-section' },
    h('div', { class: 'card-header' }, h('h2', { class: 'settings-section-title' }, text('settings.skills.title')), syncButton),
    h('p', { class: 'muted' }, text('settings.skills.description')),
    h('p', { class: 'field-hint' }, text('settings.skills.repositoryHint')),
    status,
    h(
      'div',
      { class: 'settings-cards' },
      [...cards.values()].map((card) => card.element),
    ),
  );
  data.skills.onCoreSkillsSynced(() => {
    if (element.isConnected) void refresh();
  });
  return { element, onShow: refresh };

  async function refresh(): Promise<void> {
    try {
      renderAllSkills(await readCoreSkills(data));
    } catch (error) {
      setText(status, formatError(error));
    }
  }

  function renderAllSkills(skills: CoreSkillView[]): void {
    for (const [projectType, card] of cards) card.renderSkills(skills.filter((skill) => skill.projectType === projectType));
  }

  async function syncNow(): Promise<void> {
    syncButton.disabled = true;
    setText(status, text('settings.skills.checking'));
    try {
      const skills = await syncCoreSkills(data);
      renderAllSkills(skills);
      setText(status, describeSyncResult(skills));
    } catch (error) {
      setText(status, formatError(error));
    } finally {
      syncButton.disabled = false;
    }
  }

  function createTypeCard(projectType: ProjectType): TypeCard {
    const typeLabel = text(projectTypes[projectType].label);
    const list = h('div', { class: 'skill-list-area' });
    const addForm = createAddForm(projectType, typeLabel);
    const element = buildCard(
      { title: typeLabel, label: typeLabel },
      h('p', { class: 'field-hint' }, text(TYPE_HINTS[projectType])),
      list,
      addForm,
    );
    return { element, renderSkills };

    function renderSkills(skills: CoreSkillView[]): void {
      setChildren(
        list,
        skills.length === 0
          ? buildMutedText(text('settings.skills.empty'))
          : h(
              'ul',
              { class: 'skill-list', 'aria-label': text('settings.skills.typeSkillsLabel', { type: typeLabel }) },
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
            skill.isBuiltIn ? buildPill(text('settings.skills.builtIn'), 'neutral') : null,
          ),
          projectType === 'feature' ? h('span', { class: 'field-hint' }, text(USAGE_HINTS[skill.usage])) : null,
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
        'aria-label': text('settings.skills.useSkillLabel', { name: skill.name }),
        onChange: async (event: Event) => {
          const toggle = event.target as HTMLInputElement;
          const row = toggle.closest('.skill-row');
          toggle.disabled = true;
          row?.setAttribute('aria-busy', 'true');
          try {
            renderAllSkills(await setCoreSkillEnabled(data, skill.id, toggle.checked));
            list.querySelector<HTMLInputElement>(`[aria-label="${toggle.getAttribute('aria-label')}"]`)?.focus();
          } catch (error) {
            toggle.checked = !toggle.checked;
            toggle.disabled = false;
            row?.removeAttribute('aria-busy');
            setText(status, formatError(error));
          }
        },
      });
    }

    function buildRemoveButton(skill: CoreSkillView, index: number): HTMLButtonElement {
      return buildButton(text('settings.skills.remove'), () => removeSkill(skill, index), {
        variant: 'danger-quiet',
        ariaLabel: text('settings.skills.removeLabel', { name: skill.name }),
      });
    }

    async function removeSkill(skill: CoreSkillView, index: number): Promise<void> {
      try {
        renderAllSkills(await removeCoreSkill(data, skill.id));
        const rowControls = list.querySelectorAll<HTMLElement>('.skill-row .button-danger-quiet, .skill-row .switch');
        (rowControls[Math.min(index, rowControls.length - 1)] ?? addForm.querySelector('summary'))?.focus();
      } catch (error) {
        setText(status, formatError(error));
      }
    }
  }

  function createAddForm(projectType: ProjectType, typeLabel: Text | string): HTMLDetailsElement {
    const idPrefix = `skill-${projectType}`;
    const nameInput = buildTextInput(`${idPrefix}-name`, 'bug-triage');
    const usageSelect = h(
      'select',
      { id: `${idPrefix}-usage`, class: 'select' },
      (['review', 'brief'] as const).map((usage) => h('option', { value: usage }, text(USAGE_LABELS[usage]))),
    );
    const sourceSelect = h(
      'select',
      { id: `${idPrefix}-source`, class: 'select', onChange: showSourceFields },
      SOURCE_KINDS.map(({ kind, label }) => h('option', { value: kind }, text(label))),
    );
    const repoInput = buildTextInput(`${idPrefix}-repo`, 'acme/app');
    const refInput = buildTextInput(`${idPrefix}-ref`, 'dev');
    const folderInput = buildTextInput(`${idPrefix}-folder`, '');
    const folderHint = h('span', { id: `${idPrefix}-folder-hint`, class: 'field-hint' });
    folderInput.setAttribute('aria-describedby', folderHint.id);
    const githubFields = h(
      'div',
      { class: 'skill-form-row' },
      buildField(text('common.repository'), repoInput),
      buildField(text('settings.skills.branch'), refInput, text('settings.skills.branchHint')),
    );
    const folderField = h(
      'div',
      { class: 'field' },
      h('label', { class: 'field-label', for: folderInput.id }, text('common.folder')),
      folderInput,
      folderHint,
    );
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const addButton = buildButton(text('settings.skills.add'), () => {}, {
      type: 'submit',
      ariaLabel: text('settings.skills.addSkillLabel', { type: typeLabel }),
    });
    nameInput.addEventListener('input', showSourceFields);
    const details = h(
      'details',
      { class: 'skill-add' },
      h('summary', { class: 'skill-add-summary' }, text('settings.skills.addSkill')),
      h(
        'form',
        { class: 'skill-form', 'aria-label': text('settings.skills.addSkillLabel', { type: typeLabel }), onSubmit: submit },
        h(
          'div',
          { class: 'skill-form-row' },
          buildField(text('common.name'), nameInput, text('settings.skills.nameHint')),
          buildField(text('settings.skills.source'), sourceSelect),
          projectType === 'feature' ? buildField(text('settings.skills.useAs'), usageSelect) : null,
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
      setText(
        folderHint,
        kind === 'github'
          ? text('settings.skills.folderHint')
          : text('settings.skills.folderDefaultHint', { folder: `.claude/skills/${skillName}` }),
      );
    }

    async function submit(event: Event): Promise<void> {
      event.preventDefault();
      error.hidden = true;
      addButton.disabled = true;
      try {
        const skills = await addCoreSkill(data, {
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
        setText(error, formatError(addError));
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
  return skill.isFound ? buildPill(text('settings.skills.found'), 'success') : buildPill(text('settings.skills.notFound'), 'warning');
}

function describeSource(source: SkillSource): Text {
  if (source.kind === 'github') {
    return source.ref
      ? text('settings.skills.githubSource', { repo: source.repo, ref: source.ref, folder: source.path })
      : text('settings.skills.githubSourceDefaultBranch', { repo: source.repo, folder: source.path });
  }
  if (source.kind === 'repository') return text('settings.skills.repositorySource', { folder: source.path });
  return text('settings.skills.pluginSource');
}

function buildNotFoundHint(source: SkillSource): HTMLElement | null {
  if (source.kind === 'plugin') return h('span', { class: 'field-hint' }, text('settings.skills.installPlugin'));
  if (source.kind === 'repository') return h('span', { class: 'field-hint' }, text('settings.skills.notInMainClone'));
  return null;
}

function buildSyncLines(skill: CoreSkillView, sync: SkillSync): HTMLElement[] {
  const time = formatRelativeTime(sync.checkedAt);
  const checkLine = h(
    'span',
    { class: 'field-hint' },
    sync.commit
      ? text('settings.skills.commitChecked', { commit: sync.commit.slice(0, SHORT_COMMIT_LENGTH), time })
      : text('settings.skills.checked', { time }),
  );
  if (!sync.errorMessage) return [checkLine];
  const message = decodeErrorMessage(sync.errorMessage);
  const errorLine = h('span', { class: 'form-error' }, text('settings.skills.lastCheckFailed', { message }));
  const fallbackLine =
    skill.isBuiltIn && skill.isFound && !sync.commit ? h('span', { class: 'field-hint' }, text('settings.skills.bundledCopy')) : null;
  return fallbackLine ? [checkLine, errorLine, fallbackLine] : [checkLine, errorLine];
}

function describeSyncResult(skills: CoreSkillView[]): Text {
  const githubSkills = skills.filter((skill) => skill.source.kind === 'github' && skill.isEnabled);
  if (githubSkills.length === 0) return text('settings.skills.noGithubSkill');
  const failedCount = githubSkills.filter((skill) => skill.sync?.errorMessage).length;
  return failedCount > 0 ? text('settings.skills.checkFailedCount', { count: failedCount }) : text('settings.skills.upToDate');
}

function buildTextInput(id: string, placeholder: string): HTMLInputElement {
  return h('input', { id, class: 'input mono', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder });
}

function buildField(label: Text | string, control: HTMLInputElement | HTMLSelectElement, hint?: Text | string): HTMLDivElement {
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
