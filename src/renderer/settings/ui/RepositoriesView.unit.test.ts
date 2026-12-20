import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { InvokeApi, Repository, RepositoryDraft, Settings } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type TranslationParams, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { writeSettings } from '../application/queries.ts';
import RepositoriesView from './RepositoriesView.vue';

const BLOG = generateRepository({
  id: 'blog',
  path: '/git/blog',
  worktreeDir: '/git/blog-worktrees',
  baseBranch: 'main',
  setupCommand: 'npm ci',
});
// A path that ends with a slash: its name is its last folder all the same.
const SHOP = generateRepository({ id: 'shop', path: '/git/shop/', worktreeDir: '/trees/shop', baseBranch: 'dev', setupCommand: '' });
const DOCS = generateRepository({
  id: 'docs',
  path: '/git/docs',
  worktreeDir: '/git/docs-worktrees',
  baseBranch: 'main',
  setupCommand: '',
});
const NAMES: Record<string, string> = { blog: 'blog', shop: 'shop', docs: 'docs' };
const SETTINGS = generateSettings({ repositories: [BLOG, SHOP], defaultRepositoryId: 'blog' });
const WITH_DOCS: Settings = { ...SETTINGS, repositories: [BLOG, SHOP, DOCS] };
const DRAFT: RepositoryDraft = { path: '/git/docs', worktreeDir: '/git/docs-worktrees', baseBranch: 'main', setupCommand: '' };

beforeEach(() => {
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
  // Nor does it refuse the focus to a disabled button, as browsers do: the focus must wait until the buttons of the
  // repositories wait no more.
  const focus = Reflect.get<HTMLElement, 'focus'>(HTMLElement.prototype, 'focus');
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
    if (!(this instanceof HTMLButtonElement && this.disabled)) focus.call(this, options);
  });
});

afterEach(() => {
  document.head.replaceChildren();
});

async function drawRepositories(
  calls: Partial<InvokeApi> = {},
  { settings = SETTINGS, language = 'en' }: { settings?: Settings; language?: Language } = {},
) {
  const devaim = createFakeDevaim({ fetchSettings: () => Promise.resolve(settings), ...calls });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, settings);
  const { host } = await app.mountScreen(RepositoriesView, {});
  return { app, devaim, host, section: () => host.firstElementChild as HTMLElement };
}

function findAddButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Add repository' });
}

function findForm(name: string): HTMLFormElement {
  return screen.getByRole<HTMLFormElement>('form', { name });
}

function findField(form: HTMLElement, label: string): HTMLInputElement {
  return within(form).getByRole<HTMLInputElement>('textbox', { name: label });
}

function readFormValues(form: HTMLElement) {
  return {
    path: findField(form, 'Repository').value,
    worktreeDir: findField(form, 'Worktree folder').value,
    baseBranch: findField(form, 'Base branch').value,
    setupCommand: findField(form, 'Setup command').value,
  };
}

// The focus moves once the section is drawn again after the outcome shows: waits for it, then tells whether it came.
async function waitForFocus(find: () => Element): Promise<boolean> {
  await vi
    .waitFor(() => {
      expect(document.activeElement).toBe(find());
    })
    .catch(() => undefined);
  return document.activeElement === find();
}

async function openAddForm(): Promise<HTMLFormElement> {
  await userEvent.click(findAddButton());
  return findForm('Add repository');
}

// The markup of the old section (settings/repository-section.ts, deleted when the section moved to Vue), written from
// the old code and checked against the old section rendered in each state of this file, in English and French. The old
// alert kept its last text while hidden, which no one sees or hears: the builder draws it empty.
interface OldState {
  readonly repositories?: readonly Repository[];
  readonly defaultRepositoryId?: string;
  // The form shown: the one that adds a repository, or the one that edits the repository of that id.
  readonly form?: 'add' | { readonly editing: string };
  readonly isSaving?: boolean;
  readonly isBusy?: boolean;
  readonly error?: string;
  readonly status?: string;
}

function buildOldSection(
  language: Language,
  { repositories = [BLOG, SHOP], defaultRepositoryId = 'blog', form, isSaving = false, isBusy = false, error, status = '' }: OldState,
): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  const disabled = (isDisabled: boolean): Record<string, string> => (isDisabled ? { disabled: '' } : {});
  const field = (id: string, label: string, hint?: string) =>
    element(
      'div',
      { class: 'field' },
      element('label', { class: 'field-label', for: id }, label),
      element('input', {
        class: 'input mono',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        ...(id === 'repo-path' ? { 'data-repo-field': 'path' } : {}),
        id,
        ...(hint === undefined ? {} : { 'aria-describedby': `${id}-hint` }),
      }),
      hint === undefined ? null : element('p', { id: `${id}-hint`, class: 'field-hint' }, hint),
    );
  const formCard = (title: string, submit: string) =>
    element(
      'article',
      { class: 'card' },
      element('div', { class: 'card-header' }, element('h3', { class: 'card-title' }, title)),
      element(
        'form',
        { class: 'settings-form', 'aria-label': title },
        field('repo-path', t('common.repository'), t('settings.repository.repositoryHint')),
        field('repo-worktree', t('settings.repository.worktreeFolder')),
        field('repo-base-branch', t('settings.repository.baseBranch')),
        field('repo-setup-command', t('settings.repository.setupCommand'), t('settings.repository.setupHint')),
        element(
          'div',
          { class: 'form-actions' },
          element('button', { class: 'button button-primary', type: 'submit', ...disabled(isSaving) }, submit),
          element('button', { class: 'button button-quiet', type: 'button' }, t('common.cancel')),
        ),
      ),
    );
  const detail = (label: string, value: HTMLElement) => [element('dt', { class: 'muted' }, label), element('dd', {}, value)];
  const card = (repository: Repository, name: string) => {
    const isDefault = repository.id === defaultRepositoryId;
    const titleId = `repo-card-title-${repository.id}`;
    const button = (label: string, ariaLabel: string, variant = '', data: Record<string, string> = {}) =>
      element(
        'button',
        { class: `button${variant} button-small`, type: 'button', ...disabled(isBusy), 'aria-label': ariaLabel, ...data },
        label,
      );
    return element(
      'article',
      { class: 'card', 'aria-labelledby': titleId },
      element(
        'div',
        { class: 'card-header' },
        element(
          'h3',
          { id: titleId, class: 'card-title' },
          name,
          isDefault ? element('span', { class: 'pill tone-accent' }, t('settings.repositories.default')) : null,
        ),
        element(
          'div',
          { class: 'toolbar-actions' },
          isDefault ? null : button(t('settings.repositories.setDefault'), t('settings.repositories.setDefaultLabel', { name })),
          button(t('settings.repositories.edit'), t('settings.repositories.editLabel', { name }), '', { 'data-repo-edit': repository.id }),
          button(t('settings.repositories.remove'), t('settings.repositories.removeLabel', { name }), ' button-danger-quiet'),
        ),
      ),
      element(
        'dl',
        { class: 'repo-details' },
        ...detail(t('common.repository'), element('span', { class: 'mono' }, repository.path)),
        ...detail(t('settings.repository.worktreeFolder'), element('span', { class: 'mono' }, repository.worktreeDir)),
        ...detail(t('settings.repository.baseBranch'), element('span', { class: 'mono' }, repository.baseBranch)),
        ...detail(
          t('settings.repository.setupCommand'),
          repository.setupCommand
            ? element('span', { class: 'mono' }, repository.setupCommand)
            : element('span', { class: 'muted' }, t('settings.repositories.noSetupCommand')),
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
      element('h2', { class: 'settings-section-title' }, t('settings.repositories.title')),
      element(
        'button',
        { class: 'button button-small', type: 'button', ...(form === 'add' ? { hidden: '' } : {}) },
        t('settings.repositories.add'),
      ),
    ),
    element('p', { class: 'muted' }, t('settings.repositories.description')),
    error === undefined
      ? element('p', { class: 'form-error', role: 'alert', hidden: '' })
      : element('p', { class: 'form-error', role: 'alert' }, error),
    element('p', { class: 'field-hint', role: 'status' }, status),
    element(
      'div',
      { class: 'settings-cards' },
      form === 'add' ? formCard(t('settings.repositories.add'), t('settings.repositories.add')) : null,
      ...repositories.map((repository) => {
        const name = NAMES[repository.id] ?? repository.id;
        return typeof form === 'object' && form.editing === repository.id ? formCard(name, t('common.save')) : card(repository, name);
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

// What the Vue section changes that no one sees: the fields of BaseField each hold a hidden error line, between the
// field and its hint; the data attributes the old section found its field and its Edit buttons again by are gone.
function withInvisibleChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  for (const input of changed.querySelectorAll('input')) {
    input.removeAttribute('data-repo-field');
    input.after(element('p', { id: 'error', class: 'form-error', role: 'alert', hidden: '' }));
  }
  for (const button of changed.querySelectorAll('button')) button.removeAttribute('data-repo-edit');
  return changed;
}

// What the user approved: the button of the form keeps the focus while it saves, unavailable rather than disabled.
function withApprovedChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  const submit = changed.querySelector('form button[type="submit"]');
  if (submit?.hasAttribute('disabled')) {
    submit.removeAttribute('disabled');
    submit.setAttribute('aria-disabled', 'true');
  }
  return changed;
}

// The ids of the old section were fixed, those of Vue are generated: the tests by name check that each names what it
// should. Vue writes the classes a component is given after or before its own: the order changes nothing.
function describeSection(section: Element): Markup | null {
  return describeMarkup(section, (name, value) => {
    if (name === 'id' || name === 'for' || name === 'aria-labelledby' || name === 'aria-describedby') return '(id)';
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

function describeOld(state: OldState, language: Language = 'en') {
  return describeSection(withApprovedChanges(withInvisibleChanges(buildOldSection(language, state))));
}

describe('RepositoriesView', () => {
  it.each<{ language: Language; settings: Settings; state: OldState }>([
    { language: 'en', settings: SETTINGS, state: {} },
    { language: 'fr', settings: SETTINGS, state: {} },
    {
      language: 'en',
      settings: { ...WITH_DOCS, defaultRepositoryId: 'docs' },
      state: { repositories: [BLOG, SHOP, DOCS], defaultRepositoryId: 'docs' },
    },
  ])(
    'draws the markup of the old section in $language: each repository named by its name, the default one marked, and None for no setup command',
    async ({ language, settings, state }) => {
      const { section } = await drawRepositories({}, { settings, language });

      expect(describeSection(section())).toEqual(describeOld(state, language));
    },
  );

  it('follows the settings live: a repository the main process adds or removes shows or leaves at once', async () => {
    const { app, section } = await drawRepositories();

    writeSettings(app.data.queryClient, WITH_DOCS);
    await nextTick();
    const added = describeSection(section());
    writeSettings(app.data.queryClient, { ...SETTINGS, repositories: [BLOG] });
    await nextTick();

    expect({ added, removed: describeSection(section()) }).toEqual({
      added: describeOld({ repositories: [BLOG, SHOP, DOCS] }),
      removed: describeOld({ repositories: [BLOG] }),
    });
  });

  it('shows the Add form on top, in place of the Add button, with the focus on its Repository field and main as the base branch, as the old section', async () => {
    const { section } = await drawRepositories();

    const form = await openAddForm();

    expect({
      markup: describeSection(section()),
      isFocused: document.activeElement === findField(form, 'Repository'),
      values: readFormValues(form),
    }).toEqual({
      markup: describeOld({ form: 'add' }),
      isFocused: true,
      values: { path: '', worktreeDir: '', baseBranch: 'main', setupCommand: '' },
    });
  });

  it('fills the worktree folder from the path while the user types, until the worktree folder is edited', async () => {
    await drawRepositories();
    const form = await openAddForm();

    await userEvent.type(findField(form, 'Repository'), '/git/docs/');
    const filled = findField(form, 'Worktree folder').value;
    await userEvent.clear(findField(form, 'Repository'));
    const emptied = findField(form, 'Worktree folder').value;
    await userEvent.type(findField(form, 'Repository'), '/git/docs');
    await userEvent.type(findField(form, 'Worktree folder'), '-2');
    await userEvent.type(findField(form, 'Repository'), '-v2');

    expect({ filled, emptied, kept: readFormValues(form) }).toEqual({
      filled: '/git/docs-worktrees',
      emptied: '',
      kept: { path: '/git/docs-v2', worktreeDir: '/git/docs-worktrees-2', baseBranch: 'main', setupCommand: '' },
    });
  });

  it('adds the repository of the form: its button busy and focused while it saves, then says so, and gives the focus to Add', async () => {
    const { call, answers } = answerWhenTold<[RepositoryDraft], Settings>();
    const { section } = await drawRepositories({ addRepository: call });
    const form = await openAddForm();
    await userEvent.type(findField(form, 'Repository'), '/git/docs');
    const submit = within(form).getByRole('button', { name: 'Add repository' });

    await userEvent.click(submit);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await userEvent.click(submit);
    await userEvent.type(findField(form, 'Base branch'), '{Enter}');
    const saving = {
      markup: describeSection(section()),
      isFocused: document.activeElement === findField(form, 'Base branch'),
      calls: call.mock.calls.length,
    };
    answers[0]?.resolve(WITH_DOCS);
    await screen.findByText('Repository added.');

    expect({
      saving,
      markup: describeSection(section()),
      isAddFocused: await waitForFocus(findAddButton),
      calls: call.mock.calls,
    }).toEqual({
      saving: { markup: describeOld({ form: 'add', isSaving: true }), isFocused: true, calls: 1 },
      markup: describeOld({ repositories: [BLOG, SHOP, DOCS], status: 'Repository added.' }),
      isAddFocused: true,
      calls: [[DRAFT]],
    });
  });

  it('keeps the form and what was typed when the main process refuses it, says why, scrolls it into view, and keeps the focus on the button, as approved', async () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) {});
    const failure = new UserFacingError('errors.repositories.duplicatePath', { path: '/git/docs' });
    const { devaim, section } = await drawRepositories({ addRepository: () => Promise.reject(failure) });
    const form = await openAddForm();
    await userEvent.type(findField(form, 'Repository'), '/git/docs');
    const submit = within(form).getByRole('button', { name: 'Add repository' });

    await userEvent.click(submit);
    const alert = await screen.findByRole('alert');

    expect({
      markup: describeSection(section()),
      alert: alert.textContent,
      values: readFormValues(form),
      isFocused: document.activeElement === submit,
      scrolled: scrolled.mock.contexts,
      scrolledTo: scrolled.mock.calls,
      reads: devaim.fetchSettings.mock.calls.length,
    }).toEqual({
      markup: describeOld({ form: 'add', error: 'The repository /git/docs is already listed.' }),
      alert: 'The repository /git/docs is already listed.',
      values: DRAFT,
      isFocused: true,
      scrolled: [alert],
      scrolledTo: [[{ block: 'nearest' }]],
      reads: 1,
    });
  });

  it('shows the Edit form in place of its card, with what the repository holds and the focus on its Repository field, then saves it, says so, and gives the focus to its Edit', async () => {
    const { call, answers } = answerWhenTold<[string, RepositoryDraft], Settings>();
    const { section } = await drawRepositories({ updateRepository: call }, { settings: WITH_DOCS });

    await userEvent.click(screen.getByRole('button', { name: 'Edit shop' }));
    const form = findForm('shop');
    const opened = {
      markup: describeSection(section()),
      isFocused: document.activeElement === findField(form, 'Repository'),
      values: readFormValues(form),
    };
    // The Edit form does not fill in the worktree folder from the path, as the Add form does.
    await userEvent.type(findField(form, 'Repository'), 'v2');
    await userEvent.clear(findField(form, 'Setup command'));
    await userEvent.type(findField(form, 'Setup command'), 'make');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const saving = describeSection(section());
    const saved: Settings = { ...WITH_DOCS, repositories: [BLOG, { ...SHOP, setupCommand: 'make' }, DOCS] };
    answers[0]?.resolve(saved);
    await screen.findByText('Repository saved.');

    expect({
      opened,
      saving,
      markup: describeSection(section()),
      isEditFocused: await waitForFocus(() => screen.getByRole('button', { name: 'Edit shop' })),
      calls: call.mock.calls,
    }).toEqual({
      opened: {
        markup: describeOld({ repositories: [BLOG, SHOP, DOCS], form: { editing: 'shop' } }),
        isFocused: true,
        values: { path: '/git/shop/', worktreeDir: '/trees/shop', baseBranch: 'dev', setupCommand: '' },
      },
      saving: describeOld({ repositories: [BLOG, SHOP, DOCS], form: { editing: 'shop' }, isSaving: true }),
      markup: describeOld({ repositories: saved.repositories, status: 'Repository saved.' }),
      isEditFocused: true,
      calls: [['shop', { path: '/git/shop/v2', worktreeDir: '/trees/shop', baseBranch: 'dev', setupCommand: 'make' }]],
    });
  });

  it('closes a form on Cancel, clears the last outcome, and gives the focus back to the button that showed it, as the old section', async () => {
    const { section } = await drawRepositories({
      removeRepository: () => Promise.reject(new UserFacingError('errors.repositories.inUseOne')),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Remove shop' }));
    await screen.findByRole('alert');

    await userEvent.click(within(await openAddForm()).getByRole('button', { name: 'Cancel' }));
    const isAddFocused = await waitForFocus(findAddButton);
    await userEvent.click(screen.getByRole('button', { name: 'Edit shop' }));
    await userEvent.click(within(findForm('shop')).getByRole('button', { name: 'Cancel' }));

    expect({
      isAddFocused,
      isEditFocused: await waitForFocus(() => screen.getByRole('button', { name: 'Edit shop' })),
      markup: describeSection(section()),
    }).toEqual({
      isAddFocused: true,
      isEditFocused: true,
      markup: describeOld({}),
    });
  });

  it('shows one form at a time: Edit closes the Add form, and Add closes the Edit form', async () => {
    const { section } = await drawRepositories();

    await openAddForm();
    await userEvent.click(screen.getByRole('button', { name: 'Edit shop' }));
    const editing = describeSection(section());
    await openAddForm();

    expect({ editing, adding: describeSection(section()), forms: screen.getAllByRole('form').length }).toEqual({
      editing: describeOld({ form: { editing: 'shop' } }),
      adding: describeOld({ form: 'add' }),
      forms: 1,
    });
  });

  it('sets a repository as the default: the buttons of the repositories wait, then it says so and gives the focus to its Edit', async () => {
    const { call, answers } = answerWhenTold<[string], Settings>();
    const { section } = await drawRepositories({ setDefaultRepository: call });

    await userEvent.click(screen.getByRole('button', { name: 'Set shop as default' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const busy = describeSection(section());
    answers[0]?.resolve({ ...SETTINGS, defaultRepositoryId: 'shop' });
    await screen.findByText('Default repository updated.');

    expect({
      busy,
      markup: describeSection(section()),
      isEditFocused: await waitForFocus(() => screen.getByRole('button', { name: 'Edit shop' })),
      calls: call.mock.calls,
    }).toEqual({
      busy: describeOld({ isBusy: true }),
      markup: describeOld({ defaultRepositoryId: 'shop', status: 'Default repository updated.' }),
      isEditFocused: true,
      calls: [['shop']],
    });
  });

  it('removes a repository, says so, gives the focus to Add, and scrolls nothing into view', async () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    const { call, answers } = answerWhenTold<[string], Settings>();
    const { section } = await drawRepositories({ removeRepository: call });

    await userEvent.click(screen.getByRole('button', { name: 'Remove shop' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const busy = describeSection(section());
    answers[0]?.resolve({ ...SETTINGS, repositories: [BLOG] });
    await screen.findByText('Repository removed.');

    expect({
      busy,
      markup: describeSection(section()),
      isAddFocused: await waitForFocus(findAddButton),
      calls: call.mock.calls,
      scrolled: scrolled.mock.calls,
    }).toEqual({
      busy: describeOld({ isBusy: true }),
      markup: describeOld({ repositories: [BLOG], status: 'Repository removed.' }),
      isAddFocused: true,
      calls: [['shop']],
      scrolled: [],
    });
  });

  it('says why the main process refused a removal, scrolls it into view, reads the settings again, and gives the focus to the Edit of the repository', async () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    const { devaim, section } = await drawRepositories(
      { removeRepository: () => Promise.reject(new UserFacingError('errors.repositories.inUseOne')) },
      { language: 'fr' },
    );

    await userEvent.click(screen.getByRole('button', { name: 'Retirer shop' }));
    const alert = await screen.findByRole('alert');

    expect({
      markup: describeSection(section()),
      isEditFocused: await waitForFocus(() => screen.getByRole('button', { name: 'Modifier shop' })),
      reads: devaim.fetchSettings.mock.calls.length,
      scrolled: scrolled.mock.contexts,
    }).toEqual({
      markup: describeOld({ error: "Ce dépôt est encore utilisé par 1 projet. Supprimez-le d'abord." }, 'fr'),
      isEditFocused: true,
      reads: 1,
      scrolled: [alert],
    });
  });

  it('says why the main process refused a default, scrolls it into view, and gives the focus to the Edit of the repository', async () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    const { section } = await drawRepositories({ setDefaultRepository: () => Promise.reject(new Error('disk full')) });

    await userEvent.click(screen.getByRole('button', { name: 'Set shop as default' }));
    const alert = await screen.findByRole('alert');

    expect({
      markup: describeSection(section()),
      isEditFocused: await waitForFocus(() => screen.getByRole('button', { name: 'Edit shop' })),
      scrolled: scrolled.mock.contexts,
    }).toEqual({ markup: describeOld({ error: 'disk full' }), isEditFocused: true, scrolled: [alert] });
  });

  it('gives the focus back to the Edit of the repository its form edited, even when two repositories share a folder name', async () => {
    const first = generateRepository({ id: 'first', path: '/a/app' });
    const second = generateRepository({ id: 'second', path: '/b/app' });
    await drawRepositories({}, { settings: { ...SETTINGS, repositories: [first, second], defaultRepositoryId: 'first' } });

    const focused: boolean[] = [];
    for (const index of [0, 1]) {
      await userEvent.click(screen.getAllByRole('button', { name: 'Edit app' })[index] ?? document.body);
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      focused.push(await waitForFocus(() => screen.getAllByRole('button', { name: 'Edit app' })[index] ?? document.body));
    }

    expect(focused).toEqual([true, true]);
  });

  it('closes the Edit form of a repository gone from the settings read again after a failed save, keeps why, and gives the focus to Add, as approved', async () => {
    const { section } = await drawRepositories({
      updateRepository: () => Promise.reject(new Error('Unknown repository shop.')),
      fetchSettings: () => Promise.resolve({ ...SETTINGS, repositories: [BLOG] }),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Edit shop' }));

    await userEvent.type(findField(findForm('shop'), 'Base branch'), '{Enter}');
    await screen.findByText('Unknown repository shop.');

    expect({ markup: describeSection(section()), isAddFocused: await waitForFocus(findAddButton) }).toEqual({
      markup: describeOld({ repositories: [BLOG], error: 'Unknown repository shop.' }),
      isAddFocused: true,
    });
  });

  it('leaves the form the user went to while another was saved, with what it holds and the focus, and says how the save ended, as approved', async () => {
    const { call, answers } = answerWhenTold<[RepositoryDraft], Settings>();
    await drawRepositories({ addRepository: call });
    const adding = await openAddForm();
    await userEvent.type(findField(adding, 'Repository'), '/git/docs');
    await userEvent.click(within(adding).getByRole('button', { name: 'Add repository' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await userEvent.click(within(adding).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit shop' }));
    const editing = findForm('shop');
    await userEvent.type(findField(editing, 'Base branch'), '-next');

    answers[0]?.resolve(WITH_DOCS);
    await screen.findByText('Repository added.');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect({
      isEditKept: editing.isConnected,
      values: readFormValues(editing),
      isFocusKept: document.activeElement === findField(editing, 'Base branch'),
      cards: screen.getAllByRole('article').length,
    }).toEqual({
      isEditKept: true,
      values: { path: '/git/shop/', worktreeDir: '/trees/shop', baseBranch: 'dev-next', setupCommand: '' },
      isFocusKept: true,
      cards: 3,
    });
  });

  it('moves no focus when a save ends after the user closed its form and went on, as approved', async () => {
    const { call, answers } = answerWhenTold<[RepositoryDraft], Settings>();
    await drawRepositories({ addRepository: call });
    const adding = await openAddForm();
    await userEvent.type(findField(adding, 'Repository'), '/git/docs');
    await userEvent.click(within(adding).getByRole('button', { name: 'Add repository' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await userEvent.click(within(adding).getByRole('button', { name: 'Cancel' }));
    const editShop = screen.getByRole('button', { name: 'Edit shop' });
    editShop.focus();

    answers[0]?.resolve(WITH_DOCS);
    await screen.findByText('Repository added.');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(document.activeElement).toBe(editShop);
  });

  it('shows in an open Edit form what changes in its repository meanwhile, in the fields the user did not change, and saves them, as approved', async () => {
    const updateRepository = vi.fn(() => Promise.resolve(SETTINGS));
    const { app } = await drawRepositories({ updateRepository });
    await userEvent.click(screen.getByRole('button', { name: 'Edit shop' }));
    const form = findForm('shop');
    await userEvent.type(findField(form, 'Setup command'), 'make');

    writeSettings(app.data.queryClient, { ...SETTINGS, repositories: [BLOG, { ...SHOP, baseBranch: 'main', setupCommand: 'npm ci' }] });
    await nextTick();
    const followed = readFormValues(form);
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    expect({ followed, calls: updateRepository.mock.calls }).toEqual({
      followed: { path: '/git/shop/', worktreeDir: '/trees/shop', baseBranch: 'main', setupCommand: 'make' },
      calls: [['shop', { path: '/git/shop/', worktreeDir: '/trees/shop', baseBranch: 'main', setupCommand: 'make' }]],
    });
  });

  it('writes the status again when two saves end in the same words, so that a screen reader says it again', async () => {
    const { call, answers } = answerWhenTold<[RepositoryDraft], Settings>();
    await drawRepositories({ addRepository: call });
    for (const path of ['/git/docs', '/git/api']) {
      const form = await openAddForm();
      await userEvent.type(findField(form, 'Repository'), path);
      await userEvent.click(within(form).getByRole('button', { name: 'Add repository' }));
      if (path === '/git/docs') await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    }
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[0]?.resolve(WITH_DOCS);
    const status = screen.getByRole('status');
    await vi.waitFor(() => {
      expect(status.textContent).toBe('Repository added.');
    });
    const firstText = status.firstChild;

    answers[1]?.resolve(WITH_DOCS);
    await vi.waitFor(() => {
      expect(screen.queryByRole('form')).toBeNull();
    });

    expect({ isWrittenAgain: status.firstChild !== firstText, status: status.textContent }).toEqual({
      isWrittenAgain: true,
      status: 'Repository added.',
    });
  });

  it('gives the focus to Add when the repository of a refused removal is gone from the settings read again', async () => {
    await drawRepositories({
      removeRepository: () => Promise.reject(new Error('Unknown repository shop.')),
      fetchSettings: () => Promise.resolve({ ...SETTINGS, repositories: [BLOG] }),
    });

    await userEvent.click(screen.getByRole('button', { name: 'Remove shop' }));
    await screen.findByText('Unknown repository shop.');

    expect({ isAddFocused: await waitForFocus(findAddButton), cards: screen.getAllByRole('article').length }).toEqual({
      isAddFocused: true,
      cards: 1,
    });
  });

  it('keeps what was typed in the Add or Edit form while a default is set or a repository removed, as approved', async () => {
    const { section } = await drawRepositories(
      {
        setDefaultRepository: () => Promise.resolve({ ...WITH_DOCS, defaultRepositoryId: 'docs' }),
        removeRepository: () => Promise.reject(new Error('disk full')),
      },
      { settings: WITH_DOCS },
    );
    const adding = await openAddForm();
    await userEvent.type(findField(adding, 'Repository'), '/git/api');
    await userEvent.click(screen.getByRole('button', { name: 'Remove shop' }));
    await screen.findByText('disk full');
    const added = readFormValues(adding);
    const isAddFormKept = adding.isConnected;
    await userEvent.click(screen.getByRole('button', { name: 'Edit shop' }));
    const editing = findForm('shop');
    await userEvent.type(findField(editing, 'Base branch'), '-next');
    await userEvent.click(screen.getByRole('button', { name: 'Set docs as default' }));
    await screen.findByText('Default repository updated.');

    expect({
      added,
      isAddFormKept,
      edited: readFormValues(editing),
      isEditFormKept: editing.isConnected,
      markup: describeSection(section()),
    }).toEqual({
      added: { path: '/git/api', worktreeDir: '/git/api-worktrees', baseBranch: 'main', setupCommand: '' },
      isAddFormKept: true,
      edited: { path: '/git/shop/', worktreeDir: '/trees/shop', baseBranch: 'dev-next', setupCommand: '' },
      isEditFormKept: true,
      markup: describeOld({
        repositories: [BLOG, SHOP, DOCS],
        defaultRepositoryId: 'docs',
        form: { editing: 'shop' },
        status: 'Default repository updated.',
      }),
    });
  });

  it('says each outcome again, even in the same words: the error drawn afresh, and the status written again', async () => {
    const removeRepository = vi
      .fn<(repositoryId: string) => Promise<Settings>>()
      .mockRejectedValueOnce(new UserFacingError('errors.repositories.inUseOne'))
      .mockRejectedValueOnce(new UserFacingError('errors.repositories.inUseOne'))
      .mockResolvedValue(WITH_DOCS);
    await drawRepositories({ removeRepository, setDefaultRepository: () => Promise.resolve(WITH_DOCS) }, { settings: WITH_DOCS });

    await userEvent.click(screen.getByRole('button', { name: 'Remove shop' }));
    const first = await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Remove shop' }));
    await vi.waitFor(() => {
      expect(removeRepository).toHaveBeenCalledTimes(2);
    });
    const second = await screen.findByRole('alert');
    const status = screen.getByRole('status');
    await userEvent.click(screen.getByRole('button', { name: 'Set docs as default' }));
    await screen.findByText('Default repository updated.');
    const firstStatus = status.firstChild;
    await userEvent.click(screen.getByRole('button', { name: 'Set docs as default' }));
    await vi.waitFor(() => {
      expect(status.firstChild).not.toBe(firstStatus);
    });

    expect({
      isErrorDrawnAgain: first !== second && !first.isConnected,
      isStatusKept: status.isConnected,
      status: status.textContent,
    }).toEqual({
      isErrorDrawnAgain: true,
      isStatusKept: true,
      status: 'Default repository updated.',
    });
  });

  it('has no accessibility violations: the list, the Add form, the Edit form, a refusal and the buttons waiting', async () => {
    const { call, answers } = answerWhenTold<[string], Settings>();
    const { host } = await drawRepositories({
      setDefaultRepository: call,
      removeRepository: () => Promise.reject(new UserFacingError('errors.repositories.inUseOne')),
    });
    const list = await listAxeViolations(host);
    await openAddForm();
    const adding = await listAxeViolations(host);
    await userEvent.click(screen.getByRole('button', { name: 'Edit shop' }));
    const editing = await listAxeViolations(host);
    await userEvent.click(screen.getByRole('button', { name: 'Remove blog' }));
    await screen.findByRole('alert');
    const refused = await listAxeViolations(host);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Set shop as default' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const busy = await listAxeViolations(host);
    answers[0]?.resolve(SETTINGS);

    expect({ list, adding, editing, refused, busy }).toEqual({ list: [], adding: [], editing: [], refused: [], busy: [] });
  });
});
