import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectTypesQuery } from '#renderer/projects/index.ts';
import { formatRelativeTime } from '#renderer/shared/i18n/index.ts';
import type { CoreSkillDraft, CoreSkillView, InvokeApi, ProjectType } from '#shared/contract';
import { UserFacingError, decodeErrorMessage, encodeErrorMessage } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type TranslationParams, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateCoreSkill } from '#test-support/generators/core-skill.ts';
import { generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { coreSkillsQuery, readCoreSkillsAgain } from '../application/queries.ts';
import SkillsView from './SkillsView.vue';

const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const TRIAGE = generateCoreSkill({
  projectType: 'bug',
  name: 'bug-triage',
  usage: 'brief',
  source: { kind: 'github', repo: 'acme/skills', ref: 'main', path: 'skills/bug-triage' },
  sync: {
    id: 'bug-bug-triage',
    commit: '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567',
    checkedAt: '2026-12-20T07:00:00.000Z',
    errorMessage: null,
  },
});
const SKILLS: CoreSkillView[] = [
  generateCoreSkill({ projectType: 'bug', name: 'investigation-fundamentals', usage: 'brief', source: { kind: 'app' }, isBuiltIn: true }),
  generateCoreSkill({ projectType: 'bug', name: 'investigate-bug', usage: 'brief', isBuiltIn: true }),
  TRIAGE,
  generateCoreSkill({
    projectType: 'bug',
    name: 'lost-skill',
    usage: 'brief',
    source: { kind: 'github', repo: 'acme/missing', ref: '', path: 'skills/lost-skill' },
    isFound: false,
    sync: { id: 'bug-lost-skill', commit: null, checkedAt: '2026-12-20T11:58:00.000Z', errorMessage: 'gh: Not Found (HTTP 404)' },
  }),
  generateCoreSkill({ projectType: 'bug', name: 'plugin-skill', usage: 'brief', source: { kind: 'plugin' }, isFound: false }),
  generateCoreSkill({ projectType: 'bug', name: 'repo-skill', usage: 'brief', isFound: false }),
  generateCoreSkill({
    projectType: 'dri',
    name: 'dri-fundamentals',
    usage: 'brief',
    source: { kind: 'app' },
    isBuiltIn: true,
    isEnabled: false,
  }),
  generateCoreSkill({ projectType: 'feature', name: 'feature-fundamentals', usage: 'brief', source: { kind: 'app' }, isBuiltIn: true }),
  generateCoreSkill({ projectType: 'feature', name: 'functional-review', isBuiltIn: true, isFound: false }),
  generateCoreSkill({
    projectType: 'feature',
    name: 'brief-notes',
    usage: 'brief',
    source: { kind: 'github', repo: 'acme/skills', ref: 'v2', path: 'skills/brief-notes' },
    sync: {
      id: 'feature-brief-notes',
      commit: 'fedcba9876543210fedcba9876543210fedcba98',
      checkedAt: '2026-12-18T12:00:00.000Z',
      errorMessage: encodeErrorMessage(new UserFacingError('errors.skills.invalidRef')),
    },
  }),
];
const ADDED = generateCoreSkill({
  projectType: 'bug',
  name: 'new-skill',
  usage: 'review',
  source: { kind: 'repository', path: '' },
  isFound: false,
});
const TOGGLED = [...SKILLS, ADDED].map((skill) => (skill.name === 'investigate-bug' ? { ...skill, isEnabled: false } : skill));
const PROJECT_TYPES: readonly ProjectType[] = ['bug', 'dri', 'feature', 'free'];

// What the form that adds a skill to a project type shows: open or folded, the name typed and the source chosen, which
// the placeholder and the hint of the folder follow, busy while it adds, and the error of its last add.
interface OldForm {
  readonly isOpen?: boolean;
  readonly name?: string;
  readonly sourceKind?: 'repository' | 'github' | 'plugin';
  readonly isAdding?: boolean;
  readonly error?: string;
}

interface OldState {
  // Undefined until the skills are read: the lists stay empty.
  readonly skills?: readonly CoreSkillView[];
  readonly status?: string;
  readonly isSyncing?: boolean;
  // The skills whose switch saves.
  readonly switching?: readonly string[];
  readonly forms?: Partial<Record<ProjectType, OldForm>>;
}

// The markup of the old section (settings/skills-section.ts, deleted when the section moved to Vue), written from the
// old code and checked against the old section rendered in each state of the capture, in English and French. The old
// alert of a form kept its last text while hidden, which no one sees or hears: the builder draws it empty.
function buildOldSection(
  language: Language,
  { skills, status = '', isSyncing = false, switching = [], forms = {} }: OldState,
): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  const disabled = (isDisabled: boolean): Record<string, string> => (isDisabled ? { disabled: '' } : {});
  const hint = (content: string) => element('span', { class: 'field-hint' }, content);
  const relative = (isoDate: string) => render(formatRelativeTime(isoDate, language, NOW));
  const field = (id: string, label: string, control: HTMLElement, fieldHint?: string) => {
    if (fieldHint !== undefined) control.setAttribute('aria-describedby', `${id}-hint`);
    return element(
      'div',
      { class: 'field' },
      element('label', { class: 'field-label', for: id }, label),
      control,
      fieldHint === undefined ? null : element('span', { id: `${id}-hint`, class: 'field-hint' }, fieldHint),
    );
  };
  const input = (id: string, placeholder: string) =>
    element('input', { id, class: 'input mono', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder });
  const select = (id: string, options: Array<[string, string]>) =>
    element('select', { id, class: 'select' }, ...options.map(([value, label]) => element('option', { value }, label)));
  const describeSource = (skill: CoreSkillView) => {
    const { source } = skill;
    if (source.kind === 'app') return t('settings.skills.appSource');
    if (source.kind === 'github') {
      return source.ref
        ? t('settings.skills.githubSource', { repo: source.repo, ref: source.ref, folder: source.path })
        : t('settings.skills.githubSourceDefaultBranch', { repo: source.repo, folder: source.path });
    }
    if (source.kind === 'repository') {
      return t(skill.isBuiltIn ? 'settings.skills.repositorySourceOrDevaim' : 'settings.skills.repositorySource', { folder: source.path });
    }
    return t('settings.skills.pluginSource');
  };
  const row = (projectType: ProjectType, skill: CoreSkillView) => {
    const isSwitching = switching.includes(skill.id);
    const sync = skill.isEnabled ? skill.sync : null;
    const missing =
      skill.isEnabled && !skill.isFound && skill.source.kind === 'plugin'
        ? t('settings.skills.installPlugin')
        : skill.isEnabled && !skill.isFound && skill.source.kind === 'repository'
          ? t('settings.skills.notInMainClone')
          : null;
    return element(
      'li',
      { class: 'skill-row', ...(isSwitching ? { 'aria-busy': 'true' } : {}) },
      element(
        'span',
        { class: 'skill-text' },
        element(
          'span',
          { class: 'skill-heading' },
          element('span', { class: 'skill-name mono' }, skill.name),
          skill.isBuiltIn ? element('span', { class: 'pill tone-neutral' }, t('settings.skills.builtIn')) : null,
        ),
        projectType === 'feature'
          ? hint(t(skill.usage === 'review' ? 'settings.skills.usedAsReview' : 'settings.skills.usedForBrief'))
          : null,
        hint(describeSource(skill)),
        missing === null ? null : hint(missing),
        sync
          ? hint(
              sync.commit
                ? t('settings.skills.commitChecked', { commit: sync.commit.slice(0, 7), time: relative(sync.checkedAt) })
                : t('settings.skills.checked', { time: relative(sync.checkedAt) }),
            )
          : null,
        sync?.errorMessage
          ? element(
              'span',
              { class: 'form-error' },
              t('settings.skills.lastCheckFailed', { message: render(decodeErrorMessage(sync.errorMessage)) }),
            )
          : null,
      ),
      skill.isEnabled
        ? element(
            'span',
            { class: `pill ${skill.isFound ? 'tone-success' : 'tone-warning'}` },
            t(skill.isFound ? 'settings.skills.found' : 'settings.skills.notFound'),
          )
        : null,
      element(
        'span',
        { class: 'skill-action' },
        skill.isBuiltIn
          ? element('input', {
              class: 'switch',
              type: 'checkbox',
              role: 'switch',
              'aria-label': t('settings.skills.useSkillLabel', { name: skill.name }),
              ...disabled(isSwitching),
            })
          : element(
              'button',
              {
                class: 'button button-danger-quiet button-small',
                type: 'button',
                'aria-label': t('settings.skills.removeLabel', { name: skill.name }),
              },
              t('settings.skills.remove'),
            ),
      ),
    );
  };
  const form = (projectType: ProjectType, typeLabel: string) => {
    const { isOpen = false, name = '', sourceKind = 'repository', isAdding = false, error } = forms[projectType] ?? {};
    const prefix = `skill-${projectType}`;
    const skillName = name.trim() || 'bug-triage';
    const formLabel = t('settings.skills.addSkillLabel', { type: typeLabel });
    const folderInput = input(`${prefix}-folder`, sourceKind === 'github' ? `skills/${skillName}` : `.claude/skills/${skillName}`);
    folderInput.setAttribute('aria-describedby', `${prefix}-folder-hint`);
    return element(
      'details',
      { class: 'skill-add', ...(isOpen ? { open: '' } : {}) },
      element('summary', { class: 'skill-add-summary' }, t('settings.skills.addSkill')),
      element(
        'form',
        { class: 'skill-form', 'aria-label': formLabel },
        element(
          'div',
          { class: 'skill-form-row' },
          field(`${prefix}-name`, t('common.name'), input(`${prefix}-name`, 'bug-triage'), t('settings.skills.nameHint')),
          field(
            `${prefix}-source`,
            t('settings.skills.source'),
            select(`${prefix}-source`, [
              ['repository', t('settings.skills.repositoryKind')],
              ['github', t('settings.skills.githubKind')],
              ['plugin', t('settings.skills.pluginSource')],
            ]),
          ),
          projectType === 'feature'
            ? field(
                `${prefix}-usage`,
                t('settings.skills.useAs'),
                select(`${prefix}-usage`, [
                  ['review', t('settings.skills.asReview')],
                  ['brief', t('settings.skills.forBrief')],
                ]),
              )
            : null,
        ),
        element(
          'div',
          { class: 'skill-form-row', ...(sourceKind === 'github' ? {} : { hidden: '' }) },
          field(`${prefix}-repo`, t('common.repository'), input(`${prefix}-repo`, 'acme/app')),
          field(`${prefix}-ref`, t('settings.skills.branch'), input(`${prefix}-ref`, 'dev'), t('settings.skills.branchHint')),
        ),
        element(
          'div',
          { class: 'field', ...(sourceKind === 'plugin' ? { hidden: '' } : {}) },
          element('label', { class: 'field-label', for: `${prefix}-folder` }, t('common.folder')),
          folderInput,
          element(
            'span',
            { id: `${prefix}-folder-hint`, class: 'field-hint' },
            sourceKind === 'github'
              ? t('settings.skills.folderHint')
              : t('settings.skills.folderDefaultHint', { folder: `.claude/skills/${skillName}` }),
          ),
        ),
        error === undefined
          ? element('p', { class: 'form-error', role: 'alert', hidden: '' })
          : element('p', { class: 'form-error', role: 'alert' }, error),
        element(
          'button',
          { class: 'button button-small', type: 'submit', 'aria-label': formLabel, ...disabled(isAdding) },
          t('settings.skills.add'),
        ),
      ),
    );
  };
  return element(
    'div',
    { class: 'settings-section' },
    element(
      'div',
      { class: 'card-header' },
      element('h2', { class: 'settings-section-title' }, t('settings.skills.title')),
      element('button', { class: 'button button-small', type: 'button', ...disabled(isSyncing) }, t('settings.skills.syncNow')),
    ),
    element('p', { class: 'muted' }, t('settings.skills.description')),
    element('p', { class: 'field-hint' }, t('settings.skills.repositoryHint')),
    element('p', { class: 'field-hint', role: 'status' }, status),
    element(
      'div',
      { class: 'settings-cards' },
      ...PROJECT_TYPES.map((projectType) => {
        const typeLabel = t(`domain.projectTypes.${projectType}.label`);
        const skillsOfType = skills?.filter((skill) => skill.projectType === projectType);
        return element(
          'section',
          { class: 'card', 'aria-label': typeLabel },
          element('div', { class: 'card-header' }, element('h3', { class: 'card-title' }, typeLabel)),
          element('p', { class: 'field-hint' }, t(`settings.skills.${projectType}Hint`)),
          element(
            'div',
            { class: 'skill-list-area' },
            skillsOfType === undefined
              ? null
              : skillsOfType.length === 0
                ? element('p', { class: 'muted' }, t('settings.skills.empty'))
                : element(
                    'ul',
                    { class: 'skill-list', 'aria-label': t('settings.skills.typeSkillsLabel', { type: typeLabel }) },
                    ...skillsOfType.map((skill) => row(projectType, skill)),
                  ),
          ),
          form(projectType, typeLabel),
        );
      }),
    ),
  );
}

function element(tag: string, attributes: Record<string, string> = {}, ...children: Array<Node | string | null>): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.append(...children.filter((child): child is Node | string => child !== null && child !== ''));
  return created;
}

// The ids of the old section were fixed, those of Vue are generated: the tests by name check that each names what it
// should. Vue writes the classes a component is given after or before its own: the order changes nothing.
function describeSection(section: Element): Markup | null {
  return describeMarkup(section, (name, value) => {
    if (name === 'id' || name === 'for' || name === 'aria-labelledby' || name === 'aria-describedby') return '(id)';
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

// What the Vue section changes that no one sees: the fields of BaseField each hold a hidden error line, between the
// control and its hint.
function withInvisibleChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  for (const control of changed.querySelectorAll('.field > input, .field > select')) {
    control.after(element('p', { id: 'error', class: 'form-error', role: 'alert', hidden: '' }));
  }
  return changed;
}

// What the user approved: the lines of a row and the hints of the form are paragraphs, in a div rather than a span; Sync
// now and Add keep the focus while they run, unavailable rather than disabled.
function withApprovedChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  for (const line of changed.querySelectorAll('.skill-text > span.field-hint, .skill-text > span.form-error, .field > span.field-hint')) {
    line.replaceWith(renamed(line, 'p'));
  }
  for (const text of changed.querySelectorAll('span.skill-text')) text.replaceWith(renamed(text, 'div'));
  for (const button of changed.querySelectorAll('.settings-section > .card-header > button, form button[type="submit"]')) {
    if (!button.hasAttribute('disabled')) continue;
    button.removeAttribute('disabled');
    button.setAttribute('aria-disabled', 'true');
  }
  return changed;
}

function renamed(old: Element, tag: string): HTMLElement {
  const created = document.createElement(tag);
  for (const { name, value } of old.attributes) created.setAttribute(name, value);
  created.append(...old.childNodes);
  return created;
}

function describeOld(state: OldState, language: Language = 'en') {
  return describeSection(withApprovedChanges(withInvisibleChanges(buildOldSection(language, state))));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
  // Nor does it refuse the focus to a disabled control, as browsers do: the focus must wait until the switch saved.
  const focus = Reflect.get<HTMLElement, 'focus'>(HTMLElement.prototype, 'focus');
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
    if (!((this instanceof HTMLButtonElement || this instanceof HTMLInputElement) && this.disabled)) focus.call(this, options);
  });
});

afterEach(() => {
  vi.useRealTimers();
  document.head.replaceChildren();
});

async function drawSkills(calls: Partial<InvokeApi> = {}, { language = 'en' }: { language?: Language } = {}) {
  const devaim = createFakeDevaim({ listCoreSkills: () => Promise.resolve(SKILLS), ...calls });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
  const { host } = await app.mountScreen(SkillsView, {});
  const section = () => host.firstElementChild as HTMLElement;
  if (calls.listCoreSkills === undefined) await vi.waitFor(() => screen.getByRole('list', { name: 'Skills of Bug investigation' }));
  return { app, devaim, host, section };
}

function findForm(typeLabel: string): HTMLFormElement {
  return screen.getByRole<HTMLFormElement>('form', { name: `Add a skill to ${typeLabel}` });
}

async function openForm(typeLabel: string): Promise<HTMLFormElement> {
  await userEvent.click(within(screen.getByRole('region', { name: typeLabel })).getByText('Add a skill'));
  return findForm(typeLabel);
}

function findField(form: HTMLElement, label: string): HTMLInputElement {
  return within(form).getByLabelText<HTMLInputElement>(label, { selector: 'input' });
}

function readForm(form: HTMLElement) {
  return {
    name: findField(form, 'Name').value,
    source: within(form).getByLabelText<HTMLSelectElement>('Source').value,
    repo: findField(form, 'Repository').value,
    ref: findField(form, 'Branch').value,
    folder: findField(form, 'Folder').value,
  };
}

function findSwitch(name: string): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('switch', { name: `Use the ${name} skill` });
}

function findRemove(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: `Remove the ${name} skill` });
}

function findSyncNow(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Sync now' });
}

// Chromium takes the focus from a control that becomes disabled, and gives it to the page, as happy-dom does not, not
// even on blur(): a button outside the section stands for the page, to show that the section gives the focus back.
function moveFocusToPage(): void {
  const page = document.createElement('button');
  document.body.append(page);
  page.focus();
  onTestFinished(() => {
    page.remove();
  });
}

// The focus moves once the section is drawn again after a change ends: waits for it, then tells whether it came.
async function waitForFocus(find: () => Element): Promise<boolean> {
  await vi
    .waitFor(() => {
      expect(document.activeElement).toBe(find());
    })
    .catch(() => undefined);
  return document.activeElement === find();
}

const OPEN_BUG_FORM = { bug: { isOpen: true } } as const;

describe('SkillsView', () => {
  it.each<Language>(['en', 'fr'])(
    'draws the cards with empty lists until the skills are read, then the markup of the old section, in %s',
    async (language) => {
      const { call, answers } = answerWhenTold<[], CoreSkillView[]>();
      const { section } = await drawSkills({ listCoreSkills: call }, { language });
      const reading = describeSection(section());

      answers[0]?.resolve(SKILLS);
      await vi.waitFor(() => {
        expect(section().querySelectorAll('li')).toHaveLength(SKILLS.length);
      });

      expect({ reading, read: describeSection(section()) }).toEqual({
        reading: describeOld({}, language),
        read: describeOld({ skills: SKILLS }, language),
      });
    },
  );

  it('follows the skills live, and times the checks from their last read or write', async () => {
    const { app, devaim, section } = await drawSkills();

    app.data.queryClient.setQueryData(coreSkillsQuery(devaim).queryKey, [...SKILLS, ADDED]);
    await nextTick();
    const written = describeSection(section());
    vi.setSystemTime(NOW + 60 * 60_000);
    app.data.queryClient.setQueryData(coreSkillsQuery(devaim).queryKey, [...SKILLS, ADDED]);
    await nextTick();

    expect({ written, check: within(findRemove('bug-triage').closest('li') as HTMLElement).getByText(/^Commit/).textContent }).toEqual({
      written: describeOld({ skills: [...SKILLS, ADDED] }),
      check: 'Commit 0a1b2c3, checked 6 hours ago',
    });
  });

  it('shows the fields of the source chosen, the folder of the name typed, and asks only feature projects what a skill is used for', async () => {
    const { section } = await drawSkills();

    const bugForm = await openForm('Bug investigation');
    await userEvent.type(findField(bugForm, 'Name'), 'new-skill');
    await userEvent.selectOptions(within(bugForm).getByLabelText('Source'), 'github');
    const fromGithub = { markup: describeSection(section()), placeholder: findField(bugForm, 'Folder').placeholder };
    await userEvent.selectOptions(within(bugForm).getByLabelText('Source'), 'plugin');
    const fromPlugin = describeSection(section());
    const featureForm = await openForm('Feature implementation');
    await userEvent.type(findField(featureForm, 'Name'), 'brief-two');

    expect({
      fromGithub,
      fromPlugin,
      withUsage: describeSection(section()),
      usages: [...within(featureForm).getByLabelText<HTMLSelectElement>('Use as').options].map(({ value }) => value),
      bugUsage: within(bugForm).queryByLabelText('Use as'),
    }).toEqual({
      fromGithub: {
        markup: describeOld({ skills: SKILLS, forms: { bug: { isOpen: true, name: 'new-skill', sourceKind: 'github' } } }),
        placeholder: 'skills/new-skill',
      },
      fromPlugin: describeOld({ skills: SKILLS, forms: { bug: { isOpen: true, name: 'new-skill', sourceKind: 'plugin' } } }),
      withUsage: describeOld({
        skills: SKILLS,
        forms: { bug: { isOpen: true, name: 'new-skill', sourceKind: 'plugin' }, feature: { isOpen: true, name: 'brief-two' } },
      }),
      usages: ['review', 'brief'],
      bugUsage: null,
    });
  });

  it('adds the skill of the form: Add busy and focused while it adds, as approved, then the form emptied but for its source, and the focus on its Name', async () => {
    const { call, answers } = answerWhenTold<[CoreSkillDraft], CoreSkillView[]>();
    const { section } = await drawSkills({ addCoreSkill: call });
    const form = await openForm('Bug investigation');
    await userEvent.type(findField(form, 'Name'), ' new-skill ');
    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'github');
    await userEvent.type(findField(form, 'Repository'), 'acme/skills');
    await userEvent.type(findField(form, 'Folder'), 'skills/new-skill');
    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'repository');
    const add = within(form).getByRole('button', { name: 'Add a skill to Bug investigation' });

    await userEvent.click(add);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await userEvent.type(findField(form, 'Name'), '{Enter}');
    await userEvent.click(add);
    const adding = { markup: describeSection(section()), isFocused: document.activeElement === add, calls: call.mock.calls.length };
    moveFocusToPage();
    answers[0]?.resolve([...SKILLS, ADDED]);
    await vi.waitFor(() => {
      expect(findField(form, 'Name').value).toBe('');
    });

    expect({
      adding,
      isNameFocused: await waitForFocus(() => findField(form, 'Name')),
      markup: describeSection(section()),
      values: readForm(form),
      calls: call.mock.calls,
    }).toEqual({
      adding: {
        markup: describeOld({ skills: SKILLS, forms: { bug: { isOpen: true, name: ' new-skill ', isAdding: true } } }),
        isFocused: true,
        calls: 1,
      },
      isNameFocused: true,
      markup: describeOld({ skills: [...SKILLS, ADDED], forms: OPEN_BUG_FORM }),
      values: { name: '', source: 'repository', repo: '', ref: '', folder: '' },
      calls: [[{ projectType: 'bug', name: 'new-skill', source: { kind: 'repository', path: 'skills/new-skill' }, usage: 'review' }]],
    });
  });

  it('sends what a feature skill is used for, and the fields of GitHub as typed, its Add alone busy while it adds', async () => {
    const { call, answers } = answerWhenTold<[CoreSkillDraft], CoreSkillView[]>();
    await drawSkills({ addCoreSkill: call });
    const bugForm = await openForm('Bug investigation');
    const form = await openForm('Feature implementation');
    await userEvent.type(findField(form, 'Name'), 'brief-two');
    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'github');
    await userEvent.type(findField(form, 'Repository'), ' acme/skills');
    await userEvent.type(findField(form, 'Branch'), 'v2 ');
    await userEvent.selectOptions(within(form).getByLabelText('Use as'), 'brief');

    await userEvent.click(within(form).getByRole('button', { name: 'Add a skill to Feature implementation' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const busy = [form, bugForm].map((each) =>
      within(each)
        .getByRole('button', { name: /^Add a skill to/ })
        .getAttribute('aria-disabled'),
    );
    answers[0]?.resolve(SKILLS);
    await vi.waitFor(() => {
      expect(findField(form, 'Name').value).toBe('');
    });

    expect({
      busy,
      calls: call.mock.calls,
      values: readForm(form),
      usage: within(form).getByLabelText<HTMLSelectElement>('Use as').value,
    }).toEqual({
      busy: ['true', null],
      calls: [
        [
          {
            projectType: 'feature',
            name: 'brief-two',
            source: { kind: 'github', repo: ' acme/skills', ref: 'v2 ', path: '' },
            usage: 'brief',
          },
        ],
      ],
      values: { name: '', source: 'github', repo: '', ref: '', folder: '' },
      usage: 'brief',
    });
  });

  it('says why the main process refused a skill, keeps what was typed and the focus on Add, as approved, and says it again at the next refusal', async () => {
    const failure = new UserFacingError('errors.skills.invalidName');
    const { devaim, section } = await drawSkills({ addCoreSkill: () => Promise.reject(failure) });
    const form = await openForm('Bug investigation');
    await userEvent.type(findField(form, 'Name'), 'new-skill');
    const add = within(form).getByRole('button', { name: 'Add a skill to Bug investigation' });

    await userEvent.click(add);
    const alert = await within(form).findByRole('alert');
    const refused = {
      markup: describeSection(section()),
      values: readForm(form),
      isFocused: document.activeElement === add,
      reads: devaim.listCoreSkills.mock.calls.length,
    };
    await userEvent.click(add);
    await vi.waitFor(() => {
      expect(within(form).getByRole('alert')).not.toBe(alert);
    });

    expect({ refused, again: within(form).getByRole('alert').textContent }).toEqual({
      refused: {
        markup: describeOld({
          skills: SKILLS,
          forms: {
            bug: {
              isOpen: true,
              name: 'new-skill',
              error: 'A skill name uses lowercase letters, digits and dashes, like investigate-bug.',
            },
          },
        }),
        values: { name: 'new-skill', source: 'repository', repo: '', ref: '', folder: '' },
        isFocused: true,
        reads: 2,
      },
      again: 'A skill name uses lowercase letters, digits and dashes, like investigate-bug.',
    });
  });

  it('turns a built-in skill off: the switch waits while it saves, its row busy, then shows what was saved and gets the focus back', async () => {
    const { call, answers } = answerWhenTold<[string, boolean], CoreSkillView[]>();
    const { section } = await drawSkills({ setCoreSkillEnabled: call });
    const toggled = SKILLS.map((skill) => (skill.name === 'investigate-bug' ? { ...skill, isEnabled: false } : skill));

    await userEvent.click(findSwitch('investigate-bug'));
    const saving = { markup: describeSection(section()), isOn: findSwitch('investigate-bug').checked };
    moveFocusToPage();
    answers[0]?.resolve(toggled);
    await vi.waitFor(() => {
      expect(findSwitch('investigate-bug').disabled).toBe(false);
    });

    expect({
      saving,
      isFocused: await waitForFocus(() => findSwitch('investigate-bug')),
      markup: describeSection(section()),
      isOn: findSwitch('investigate-bug').checked,
      calls: call.mock.calls,
    }).toEqual({
      saving: { markup: describeOld({ skills: SKILLS, switching: ['bug-investigate-bug'] }), isOn: false },
      isFocused: true,
      markup: describeOld({ skills: toggled }),
      isOn: false,
      calls: [['bug-investigate-bug', false]],
    });
  });

  it('turns a switch back and says why once its save fails, gives it the focus back, as approved, and reads the skills again', async () => {
    const { call, answers } = answerWhenTold<[string, boolean], CoreSkillView[]>();
    const { devaim, section } = await drawSkills({ setCoreSkillEnabled: call });

    await userEvent.click(findSwitch('investigate-bug'));
    moveFocusToPage();
    answers[0]?.reject(new Error('disk full'));
    await vi.waitFor(() => {
      expect(findSwitch('investigate-bug').disabled).toBe(false);
    });

    expect({
      isFocused: await waitForFocus(() => findSwitch('investigate-bug')),
      markup: describeSection(section()),
      isOn: findSwitch('investigate-bug').checked,
      reads: devaim.listCoreSkills.mock.calls.length,
    }).toEqual({ isFocused: true, markup: describeOld({ skills: SKILLS, status: 'disk full' }), isOn: true, reads: 2 });
  });

  it('saves two switches at once, each waiting for its own save', async () => {
    const { call, answers } = answerWhenTold<[string, boolean], CoreSkillView[]>();
    await drawSkills({ setCoreSkillEnabled: call });

    await userEvent.click(findSwitch('investigate-bug'));
    await userEvent.click(findSwitch('feature-fundamentals'));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[1]?.resolve(SKILLS.map((skill) => (skill.name === 'feature-fundamentals' ? { ...skill, isEnabled: false } : skill)));
    await vi.waitFor(() => {
      expect(findSwitch('feature-fundamentals').disabled).toBe(false);
    });

    expect({
      first: { isOn: findSwitch('investigate-bug').checked, isWaiting: findSwitch('investigate-bug').disabled },
      second: { isOn: findSwitch('feature-fundamentals').checked, isWaiting: findSwitch('feature-fundamentals').disabled },
    }).toEqual({ first: { isOn: false, isWaiting: true }, second: { isOn: false, isWaiting: false } });
  });

  it('says that Sync now checks, busy and focused, as approved, then how the check went, with the skills it answers', async () => {
    const { call, answers } = answerWhenTold<[], CoreSkillView[]>();
    const { section } = await drawSkills({ syncCoreSkills: call });

    await userEvent.click(findSyncNow());
    await userEvent.click(findSyncNow());
    const checking = {
      markup: describeSection(section()),
      isFocused: document.activeElement === findSyncNow(),
      calls: call.mock.calls.length,
    };
    answers[0]?.resolve(TOGGLED);
    await screen.findByText('The check failed for 2 of the skills from GitHub.');

    expect({ checking, markup: describeSection(section()), isFocused: document.activeElement === findSyncNow() }).toEqual({
      checking: {
        markup: describeOld({ skills: SKILLS, status: 'Checking the skills from GitHub…', isSyncing: true }),
        isFocused: true,
        calls: 1,
      },
      markup: describeOld({ skills: TOGGLED, status: 'The check failed for 2 of the skills from GitHub.' }),
      isFocused: true,
    });
  });

  it('says why Sync now failed', async () => {
    const { section } = await drawSkills({ syncCoreSkills: () => Promise.reject(new Error('gh: Not Found (HTTP 404)')) });

    await userEvent.click(findSyncNow());
    await screen.findByText('gh: Not Found (HTTP 404)');

    expect(describeSection(section())).toEqual(describeOld({ skills: SKILLS, status: 'gh: Not Found (HTTP 404)' }));
  });

  it('removes a skill and gives the focus to the row that takes its place, else to the last row, else to Add a skill', async () => {
    let skills: CoreSkillView[] = [...SKILLS, generateCoreSkill({ projectType: 'free', name: 'notes' })];
    const remove = vi.fn((skillId: string) => {
      skills = skills.filter((skill) => skill.id !== skillId);
      return Promise.resolve(skills);
    });
    await drawSkills({ removeCoreSkill: remove, listCoreSkills: () => Promise.resolve(skills) });
    await vi.waitFor(() => screen.getByRole('list', { name: 'Skills of Bug investigation' }));
    const focusAfterRemoving = async (name: string, next: () => Element) => {
      await userEvent.click(findRemove(name));
      return waitForFocus(next);
    };

    expect({
      middle: await focusAfterRemoving('bug-triage', () => findRemove('lost-skill')),
      next: await focusAfterRemoving('plugin-skill', () => findRemove('repo-skill')),
      last: await focusAfterRemoving('repo-skill', () => findRemove('lost-skill')),
      addASkill: await focusAfterRemoving('notes', () =>
        within(screen.getByRole('region', { name: 'Free project' })).getByText('Add a skill'),
      ),
      calls: remove.mock.calls,
      empty: within(screen.getByRole('region', { name: 'Free project' })).getByText('No skill yet.').tagName,
    }).toEqual({
      middle: true,
      next: true,
      last: true,
      addASkill: true,
      calls: [['bug-bug-triage'], ['bug-plugin-skill'], ['bug-repo-skill'], ['free-notes']],
      empty: 'P',
    });
  });

  it('says why a removal failed when the skill is already gone, which leaves once the skills are read again, and gives the focus to the row that takes its place, as approved', async () => {
    const failure = new Error('No added core skill with id bug-plugin-skill.');
    const gone = SKILLS.filter((skill) => skill.name !== 'plugin-skill');
    const list = vi.fn().mockResolvedValueOnce(SKILLS).mockResolvedValue(gone);
    const { section } = await drawSkills({ listCoreSkills: list, removeCoreSkill: () => Promise.reject(failure) });
    await vi.waitFor(() => screen.getByRole('list', { name: 'Skills of Bug investigation' }));

    await userEvent.click(findRemove('plugin-skill'));
    await screen.findByText('No added core skill with id bug-plugin-skill.');

    expect({ isRepoFocused: await waitForFocus(() => findRemove('repo-skill')), markup: describeSection(section()) }).toEqual({
      isRepoFocused: true,
      markup: describeOld({ skills: gone, status: 'No added core skill with id bug-plugin-skill.' }),
    });
  });

  it('gives the focus to the row that takes its place in a card below the first', async () => {
    let skills: CoreSkillView[] = [...SKILLS, ...['a', 'b', 'c'].map((name) => generateCoreSkill({ projectType: 'free', name }))];
    const remove = vi.fn((skillId: string) => {
      skills = skills.filter((skill) => skill.id !== skillId);
      return Promise.resolve(skills);
    });
    await drawSkills({ removeCoreSkill: remove, listCoreSkills: () => Promise.resolve(skills) });
    await vi.waitFor(() => screen.getByRole('list', { name: 'Skills of Free project' }));

    await userEvent.click(findRemove('a'));

    expect(await waitForFocus(() => findRemove('b'))).toBe(true);
  });

  it('keeps what the hidden fields hold, and the name as typed, and sends the form to no page', async () => {
    await drawSkills({ addCoreSkill: () => new Promise(() => undefined) });
    const form = await openForm('Bug investigation');
    await userEvent.type(findField(form, 'Name'), ' new-skill ');
    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'github');
    await userEvent.type(findField(form, 'Repository'), 'acme/skills');
    await userEvent.type(findField(form, 'Branch'), 'v2');
    await userEvent.type(findField(form, 'Folder'), 'skills/new-skill');

    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'plugin');
    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'github');

    const values = readForm(form);
    const submit = new Event('submit', { cancelable: true });
    form.dispatchEvent(submit);

    expect({ values, isPageSent: !submit.defaultPrevented }).toEqual({
      values: { name: ' new-skill ', source: 'github', repo: 'acme/skills', ref: 'v2', folder: 'skills/new-skill' },
      isPageSent: false,
    });
  });

  it('hides the checks and the Found pill of a skill turned off', async () => {
    const turnedOff = generateCoreSkill({
      projectType: 'bug',
      name: 'synced-off',
      source: { kind: 'github', repo: 'acme/skills', ref: '', path: 'skills/synced-off' },
      isBuiltIn: true,
      isEnabled: false,
      isFound: false,
      sync: {
        id: 'bug-synced-off',
        commit: '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567',
        checkedAt: '2026-12-20T07:00:00.000Z',
        errorMessage: 'gh: Not Found (HTTP 404)',
      },
    });
    const { section } = await drawSkills({ listCoreSkills: () => Promise.resolve([...SKILLS, turnedOff]) });
    await vi.waitFor(() => screen.getByRole('switch', { name: 'Use the synced-off skill' }));

    expect({
      markup: describeSection(section()),
      lines: within(findSwitch('synced-off').closest('li') as HTMLElement).queryAllByText(/0a1b2c3|HTTP 404|found/i),
    }).toEqual({ markup: describeOld({ skills: [...SKILLS, turnedOff] }), lines: [] });
  });

  it('says why a removal failed, keeps the row and the focus on its Remove, even when the read that follows adds a row above', async () => {
    const failure = new UserFacingError('errors.skills.invalidFolder');
    const above = generateCoreSkill({ projectType: 'bug', name: 'above' });
    const list = vi
      .fn()
      .mockResolvedValueOnce(SKILLS)
      .mockResolvedValue([above, ...SKILLS]);
    const { devaim, section } = await drawSkills({ listCoreSkills: list, removeCoreSkill: () => Promise.reject(failure) });
    await vi.waitFor(() => screen.getByRole('list', { name: 'Skills of Bug investigation' }));

    await userEvent.click(findRemove('plugin-skill'));
    await screen.findByText('The folder of a skill is a path inside the repository, like .claude/skills/investigate-bug.');
    await screen.findByRole('button', { name: 'Remove the above skill' });
    await nextTick();

    expect({
      markup: describeSection(section()),
      isFocused: document.activeElement === findRemove('plugin-skill'),
      reads: devaim.listCoreSkills.mock.calls.length,
    }).toEqual({
      markup: describeOld({
        skills: [above, ...SKILLS],
        status: 'The folder of a skill is a path inside the repository, like .claude/skills/investigate-bug.',
      }),
      isFocused: true,
      reads: 2,
    });
  });

  it('says why a removal failed when the skill is already gone, which leaves once the skills are read again, and gives the focus to the row that takes its place, as approved', async () => {
    const failure = new Error('No added core skill with id bug-plugin-skill.');
    const gone = SKILLS.filter((skill) => skill.name !== 'plugin-skill');
    const list = vi.fn().mockResolvedValueOnce(SKILLS).mockResolvedValue(gone);
    const { section } = await drawSkills({ listCoreSkills: list, removeCoreSkill: () => Promise.reject(failure) });
    await vi.waitFor(() => screen.getByRole('list', { name: 'Skills of Bug investigation' }));

    await userEvent.click(findRemove('plugin-skill'));
    await screen.findByText('No added core skill with id bug-plugin-skill.');

    expect({ isRepoFocused: await waitForFocus(() => findRemove('repo-skill')), markup: describeSection(section()) }).toEqual({
      isRepoFocused: true,
      markup: describeOld({ skills: gone, status: 'No added core skill with id bug-plugin-skill.' }),
    });
  });

  it('gives the focus to the row that takes its place in a card below the first', async () => {
    let skills: CoreSkillView[] = [...SKILLS, ...['a', 'b', 'c'].map((name) => generateCoreSkill({ projectType: 'free', name }))];
    const remove = vi.fn((skillId: string) => {
      skills = skills.filter((skill) => skill.id !== skillId);
      return Promise.resolve(skills);
    });
    await drawSkills({ removeCoreSkill: remove, listCoreSkills: () => Promise.resolve(skills) });
    await vi.waitFor(() => screen.getByRole('list', { name: 'Skills of Free project' }));

    await userEvent.click(findRemove('a'));

    expect(await waitForFocus(() => findRemove('b'))).toBe(true);
  });

  it('keeps what the hidden fields hold, and the name as typed, and sends the form to no page', async () => {
    await drawSkills({ addCoreSkill: () => new Promise(() => undefined) });
    const form = await openForm('Bug investigation');
    await userEvent.type(findField(form, 'Name'), ' new-skill ');
    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'github');
    await userEvent.type(findField(form, 'Repository'), 'acme/skills');
    await userEvent.type(findField(form, 'Branch'), 'v2');
    await userEvent.type(findField(form, 'Folder'), 'skills/new-skill');

    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'plugin');
    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'github');

    const values = readForm(form);
    const submit = new Event('submit', { cancelable: true });
    form.dispatchEvent(submit);

    expect({ values, isPageSent: !submit.defaultPrevented }).toEqual({
      values: { name: ' new-skill ', source: 'github', repo: 'acme/skills', ref: 'v2', folder: 'skills/new-skill' },
      isPageSent: false,
    });
  });

  it('hides the checks and the Found pill of a skill turned off', async () => {
    const turnedOff = generateCoreSkill({
      projectType: 'bug',
      name: 'synced-off',
      source: { kind: 'github', repo: 'acme/skills', ref: '', path: 'skills/synced-off' },
      isBuiltIn: true,
      isEnabled: false,
      isFound: false,
      sync: {
        id: 'bug-synced-off',
        commit: '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567',
        checkedAt: '2026-12-20T07:00:00.000Z',
        errorMessage: 'gh: Not Found (HTTP 404)',
      },
    });
    const { section } = await drawSkills({ listCoreSkills: () => Promise.resolve([...SKILLS, turnedOff]) });
    await vi.waitFor(() => screen.getByRole('switch', { name: 'Use the synced-off skill' }));

    expect({
      markup: describeSection(section()),
      lines: within(findSwitch('synced-off').closest('li') as HTMLElement).queryAllByText(/0a1b2c3|HTTP 404|found/i),
    }).toEqual({ markup: describeOld({ skills: [...SKILLS, turnedOff] }), lines: [] });
  });

  it('says why a removal failed, keeps the row and the focus on its Remove, and reads the skills again', async () => {
    const failure = new UserFacingError('errors.skills.invalidFolder');
    const { devaim, section } = await drawSkills({ removeCoreSkill: () => Promise.reject(failure) });

    await userEvent.click(findRemove('plugin-skill'));
    await screen.findByText('The folder of a skill is a path inside the repository, like .claude/skills/investigate-bug.');

    expect({
      markup: describeSection(section()),
      isFocused: document.activeElement === findRemove('plugin-skill'),
      reads: devaim.listCoreSkills.mock.calls.length,
    }).toEqual({
      markup: describeOld({
        skills: SKILLS,
        status: 'The folder of a skill is a path inside the repository, like .claude/skills/investigate-bug.',
      }),
      isFocused: true,
      reads: 2,
    });
  });

  it('says why the skills could not be read again, keeps the lists, and leaves the status as it was once a read works', async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce(SKILLS)
      .mockRejectedValueOnce(new Error('EACCES: permission denied'))
      .mockResolvedValue(TOGGLED);
    const { app, section } = await drawSkills({ listCoreSkills: list });
    await vi.waitFor(() => screen.getByRole('list', { name: 'Skills of Bug investigation' }));

    await readCoreSkillsAgain(app.data.queryClient);
    await nextTick();
    const failed = describeSection(section());
    await readCoreSkillsAgain(app.data.queryClient);
    await nextTick();

    expect({ failed, read: describeSection(section()) }).toEqual({
      failed: describeOld({ skills: SKILLS, status: 'EACCES: permission denied' }),
      read: describeOld({ skills: TOGGLED, status: 'EACCES: permission denied' }),
    });
  });

  it('says each message again, even in the same words, writing it afresh in the same status line', async () => {
    await drawSkills({ setCoreSkillEnabled: () => Promise.reject(new Error('disk full')) });
    const status = screen.getByRole('status');

    await userEvent.click(findSwitch('investigate-bug'));
    await vi.waitFor(() => {
      expect(status.textContent).toBe('disk full');
    });
    const said = status.firstChild;
    await userEvent.click(findSwitch('investigate-bug'));
    await vi.waitFor(() => {
      expect(status.firstChild).not.toBe(said);
    });

    expect({ isSameLine: screen.getByRole('status') === status, text: status.textContent }).toEqual({
      isSameLine: true,
      text: 'disk full',
    });
  });

  it('keeps the focus on a switch or a Remove while the skills are read again or written, even with a row added above, as approved', async () => {
    const { app, devaim } = await drawSkills();
    const remove = findRemove('plugin-skill');
    remove.focus();
    const above = generateCoreSkill({ projectType: 'bug', name: 'above' });

    await readCoreSkillsAgain(app.data.queryClient);
    app.data.queryClient.setQueryData(coreSkillsQuery(devaim).queryKey, [above, ...TOGGLED]);
    await nextTick();
    const removeKept = document.activeElement === findRemove('plugin-skill');
    const toggle = findSwitch('investigation-fundamentals');
    toggle.focus();
    app.data.queryClient.setQueryData(coreSkillsQuery(devaim).queryKey, [
      generateCoreSkill({ projectType: 'bug', name: 'first' }),
      ...SKILLS,
    ]);
    await nextTick();

    expect({ removeKept, switchKept: document.activeElement === findSwitch('investigation-fundamentals') }).toEqual({
      removeKept: true,
      switchKept: true,
    });
  });

  it('keeps the forms and what they hold while the skills are read again or written', async () => {
    const { app, devaim } = await drawSkills();
    const form = await openForm('Free project');
    await userEvent.type(findField(form, 'Name'), 'notes');
    await userEvent.selectOptions(within(form).getByLabelText('Source'), 'github');

    await readCoreSkillsAgain(app.data.queryClient);
    app.data.queryClient.setQueryData(coreSkillsQuery(devaim).queryKey, TOGGLED);
    await nextTick();

    expect({ values: readForm(form), isOpen: (form.closest('details') as HTMLDetailsElement).open }).toEqual({
      values: { name: 'notes', source: 'github', repo: '', ref: '', folder: '' },
      isOpen: true,
    });
  });

  it('has no accessibility violations, with a form open, a failed check and a switch saving', async () => {
    const { host } = await drawSkills({ setCoreSkillEnabled: () => new Promise(() => undefined) });
    await openForm('Bug investigation');
    await userEvent.click(findSwitch('investigate-bug'));

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
