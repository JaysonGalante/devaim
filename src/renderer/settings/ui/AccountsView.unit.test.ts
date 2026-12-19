import { fireEvent, screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capitalize } from '#shared/capitalize.ts';
import type { AccountsSummary, InvokeApi, Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type TranslationParams, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { writeSettings } from '../application/queries.ts';
import AccountsView from './AccountsView.vue';

// happy-dom measures no character, so the fit addon cannot work out the columns and rows that fit the screen: this one
// fits every terminal to 120 × 40, as a screen of that size would.
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    terminal: Terminal | null = null;
    activate(terminal: Terminal): void {
      this.terminal = terminal;
    }
    fit(): void {
      this.terminal?.resize(120, 40);
    }
    dispose(): void {}
  },
}));

const CONNECTED: AccountsSummary = {
  claudeCode: { isInstalled: true, isLoggedIn: true, authMethod: 'claude.ai', email: 'demo@acme.dev', organization: 'Acme', plan: 'max' },
  github: { isInstalled: true, isLoggedIn: true, login: 'demo-user' },
  googleCloud: {
    isInstalled: true,
    accounts: [
      { email: 'demo@acme.dev', isActive: true },
      { email: 'other@acme.dev', isActive: false },
    ],
  },
  trello: { isConnected: true, name: 'Demo User (@demo)' },
  confluence: { isConfigured: true, site: 'https://acme.atlassian.net', email: 'demo@acme.dev' },
  figma: { isConnected: true, name: 'demo (demo@example.com)' },
};
const NOTHING: AccountsSummary = {
  claudeCode: { isInstalled: true, isLoggedIn: false },
  github: { isInstalled: true, isLoggedIn: false },
  googleCloud: { isInstalled: true, accounts: [] },
  trello: { isConnected: false, error: 'invalid key' },
  confluence: { isConfigured: false, site: 'https://acme.atlassian.net', email: null },
  figma: { isConnected: false, error: 'Invalid token' },
};
const MISSING: AccountsSummary = {
  claudeCode: { isInstalled: false, isLoggedIn: false },
  github: { isInstalled: false, isLoggedIn: false },
  googleCloud: { isInstalled: false, accounts: [] },
  trello: { isConnected: false },
  confluence: { isConfigured: false, site: null, email: null },
  figma: { isConnected: false },
};
const NO_DETAILS: AccountsSummary = {
  ...CONNECTED,
  claudeCode: { isInstalled: true, isLoggedIn: true, email: null, organization: null, plan: null },
};
const PLAN_ONLY: AccountsSummary = { ...CONNECTED, claudeCode: { isInstalled: true, isLoggedIn: true, plan: 'pro' } };
const LOGGED_OUT: AccountsSummary = { ...CONNECTED, claudeCode: { isInstalled: true, isLoggedIn: false } };
const FILLED = generateSettings({
  trelloApiKey: 'key',
  confluenceSiteUrl: 'https://acme.atlassian.net',
  confluenceEmail: 'demo@acme.dev',
  savedSecrets: { trelloToken: true, confluenceApiToken: true, figmaToken: true },
});
const EMPTY = generateSettings({
  trelloApiKey: '',
  confluenceSiteUrl: '',
  confluenceEmail: '',
  savedSecrets: { trelloToken: false, confluenceApiToken: false, figmaToken: false },
});
const KEYCHAIN = new UserFacingError('errors.settings.keychainUnavailable');

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.closest('[hidden]') ? 0 : 800;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.closest('[hidden]') ? 0 : 400;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
});

afterEach(() => {
  document.head.replaceChildren();
  vi.unstubAllGlobals();
});

// The settings the main process answers a save with: the changes, and the tokens it saved, which it never gives back.
function answerSave(settings: Settings) {
  return (changes: SettingsChanges): Promise<Settings> => {
    const { secrets = {}, ...fields } = changes;
    const savedSecrets = { ...settings.savedSecrets };
    for (const [name, value] of Object.entries(secrets)) if (value) savedSecrets[name as keyof typeof savedSecrets] = true;
    return Promise.resolve({ ...settings, ...fields, savedSecrets });
  };
}

async function drawAccounts(
  calls: Partial<InvokeApi>,
  { settings = FILLED, language = 'en' }: { settings?: Settings; language?: Language } = {},
) {
  const devaim = createFakeDevaim({
    startTerminal: (request) => Promise.resolve({ sessionId: `global:${request.kind}`, launchId: 1, replay: '' }),
    stopTerminal: () => Promise.resolve(),
    writeTerminal: () => undefined,
    resizeTerminal: () => undefined,
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, settings);
  const { host } = await app.mountScreen(AccountsView, {});
  return { app, devaim, host, section: () => host.firstElementChild as HTMLElement };
}

function findForm(label: string): HTMLFormElement {
  const form = screen.getByLabelText(label).closest('form');
  if (!form) throw new Error(`No form for ${label}.`);
  return form;
}

async function typeAndSave(label: string, value: string): Promise<void> {
  await fireEvent.update(screen.getByLabelText(label), value);
  await userEvent.click(within(findForm(label)).getByRole('button', { name: 'Save' }));
}

// The markup of the old section (settings/accounts-section.ts and settings/settings-form.ts, deleted when the section
// moved to Vue), written from the old code and checked against the old section rendered in each state of this file.
interface OldState {
  readonly content: 'loading' | { readonly error: string } | { readonly accounts: AccountsSummary; readonly settings: Settings };
  readonly statuses?: Partial<Record<'figma' | 'trello' | 'confluence', string>>;
  // The old form said every token of a form was saved once a save of the form succeeded.
  readonly tokensSaidSaved?: ReadonlyArray<'figmaToken' | 'trelloToken' | 'confluenceApiToken'>;
}

function buildOldSection(language: Language, { content, statuses = {}, tokensSaidSaved = [] }: OldState): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  const cards = element('div', { class: 'settings-cards', ...(content === 'loading' && { 'aria-busy': 'true' }) });
  if (content === 'loading') cards.append(element('p', { class: 'muted' }, t('settings.accounts.loading')));
  else if ('error' in content) cards.append(element('p', { class: 'form-error', role: 'alert' }, content.error));
  else cards.append(...buildOldCards(content.accounts, content.settings));
  return element(
    'div',
    { class: 'settings-section' },
    element('h2', { class: 'settings-section-title' }, t('settings.accounts.title')),
    element('p', { class: 'muted' }, t('settings.accounts.description')),
    cards,
    element(
      'div',
      { class: 'inline-terminal-block', role: 'region', 'aria-label': t('shared.terminal.inlineLabel'), hidden: '' },
      element('p', { class: 'field-hint', hidden: '' }),
      element('div', { class: 'inline-terminal' }),
    ),
  );

  function buildOldCards(
    { claudeCode, github, googleCloud, trello, confluence, figma }: AccountsSummary,
    settings: Settings,
  ): HTMLElement[] {
    const claudeDetails = [
      claudeCode.email,
      claudeCode.organization,
      claudeCode.plan ? t('settings.accounts.plan', { plan: capitalize(claudeCode.plan) }) : null,
    ].filter(Boolean);
    const google = googleCloud.accounts.map(({ email, isActive }) => (isActive ? `${email} (${t('settings.accounts.active')})` : email));
    return [
      buildCard({
        title: 'Claude',
        status: claudeCode.isLoggedIn
          ? t('settings.accounts.signedIn')
          : t(claudeCode.isInstalled ? 'settings.accounts.signedOut' : 'settings.accounts.claudeCodeMissing'),
        isConnected: claudeCode.isLoggedIn,
        button: !claudeCode.isInstalled ? null : claudeCode.isLoggedIn ? 'logOut' : 'logIn',
        details: claudeCode.isLoggedIn && claudeDetails.length > 0 ? claudeDetails.join(' · ') : null,
        hint: t('settings.accounts.claudeHint'),
      }),
      buildCard({
        title: 'GitHub',
        status: github.isLoggedIn
          ? t('settings.accounts.signedIn')
          : t(github.isInstalled ? 'settings.accounts.signedOut' : 'settings.accounts.githubCliMissing'),
        isConnected: github.isLoggedIn,
        button: github.isInstalled && !github.isLoggedIn ? 'logIn' : null,
        details: github.login ? `@${github.login}` : null,
        hint: t('settings.accounts.githubHint'),
      }),
      buildCard({
        title: 'Google',
        status: googleCloud.isInstalled
          ? t('settings.accounts.googleCloudAccounts', { count: googleCloud.accounts.length })
          : t('settings.accounts.googleCloudCliMissing'),
        isConnected: googleCloud.accounts.length > 0,
        details: google.length > 0 ? google.join(', ') : null,
        hint: t('settings.accounts.googleHint'),
      }),
      buildCard({
        title: 'Figma',
        status: t(figma.isConnected ? 'common.connected' : 'common.notConnected'),
        isConnected: figma.isConnected,
        details: figma.name ?? null,
        hint: t('settings.accounts.figmaHint'),
        form: buildForm('figma', [{ name: 'figmaToken', label: t('settings.accounts.figmaToken'), token: true }]),
      }),
      buildCard({
        title: 'Trello',
        status: t(trello.isConnected ? 'common.connected' : 'common.notConnected'),
        isConnected: trello.isConnected,
        details: trello.name ?? null,
        hint: t('settings.accounts.trelloHint'),
        form: buildForm('trello', [
          { name: 'trelloApiKey', label: t('settings.accounts.trelloApiKey') },
          { name: 'trelloToken', label: t('settings.accounts.trelloToken'), token: true },
        ]),
      }),
      buildCard({
        title: 'Confluence',
        status: t(confluence.isConfigured ? 'settings.accounts.configured' : 'settings.accounts.notConfigured'),
        isConnected: confluence.isConfigured,
        details: confluence.isConfigured
          ? t('settings.accounts.confluenceAccount', { email: confluence.email ?? '', site: confluence.site ?? '' })
          : null,
        hint: t('settings.accounts.confluenceHint'),
        form: buildForm('confluence', [
          { name: 'confluenceSiteUrl', label: t('settings.accounts.confluenceSiteUrl'), placeholder: 'https://your-company.atlassian.net' },
          { name: 'confluenceEmail', label: t('settings.accounts.confluenceEmail') },
          { name: 'confluenceApiToken', label: t('settings.accounts.confluenceApiToken'), token: true },
        ]),
      }),
    ];

    function buildForm(
      form: 'figma' | 'trello' | 'confluence',
      fields: Array<{
        name: keyof Settings['savedSecrets'] | 'trelloApiKey' | 'confluenceSiteUrl' | 'confluenceEmail';
        label: string;
        token?: boolean;
        placeholder?: string;
      }>,
    ): HTMLElement {
      return element(
        'form',
        { class: 'settings-form' },
        ...fields.map(({ name, label, token, placeholder }) => {
          const isSaid =
            token && (settings.savedSecrets[name as keyof Settings['savedSecrets']] || tokensSaidSaved.includes(name as never));
          return element(
            'div',
            { class: 'field' },
            element('label', { class: 'field-label', for: `setting-${name}` }, label),
            element('input', {
              id: `setting-${name}`,
              class: 'input',
              type: token ? 'password' : 'text',
              ...(token && { autocomplete: 'off', placeholder: isSaid ? t('settings.form.savedPlaceholder') : '' }),
              ...(placeholder !== undefined && { placeholder }),
            }),
          );
        }),
        element(
          'div',
          { class: 'form-actions' },
          element('button', { class: 'button button-primary', type: 'submit' }, t('common.save')),
          element('p', { class: 'field-hint', role: 'status' }, statuses[form] ?? ''),
        ),
      );
    }
  }

  function buildCard({
    title,
    status,
    isConnected,
    button = null,
    details,
    hint,
    form = null,
  }: {
    title: string;
    status: string;
    isConnected: boolean;
    button?: 'logIn' | 'logOut' | null;
    details: string | null;
    hint: string;
    form?: HTMLElement | null;
  }): HTMLElement {
    const header = element(
      'div',
      { class: 'card-header' },
      element('h3', { class: 'card-title' }, title),
      element('span', { class: `pill tone-${isConnected ? 'success' : 'neutral'}` }, status),
    );
    if (button === 'logOut')
      header.append(element('button', { class: 'button button-quiet button-small', type: 'button' }, t('settings.accounts.logOut')));
    if (button === 'logIn')
      header.append(element('button', { class: 'button button-small', type: 'button' }, t('settings.accounts.logIn')));
    return element(
      'section',
      { class: 'card' },
      header,
      details === null ? null : element('p', {}, details),
      element('p', { class: 'field-hint' }, hint),
      form,
    );
  }
}

function element(tag: string, attributes: Record<string, string> = {}, ...children: Array<Node | string | null>): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.append(...children.filter((child): child is Node | string => child !== null && child !== ''));
  return created;
}

// What the Vue section adds that no one sees: the hidden line of the error of the accounts, while there is none, and the
// hidden line of the error of each field, which BaseField draws.
function withInvisibleChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  const cards = changed.querySelector('.settings-cards');
  if (cards && !cards.querySelector(':scope > .form-error'))
    cards.prepend(element('p', { class: 'form-error', role: 'alert', hidden: '' }));
  for (const input of changed.querySelectorAll('.field > input'))
    input.after(element('p', { id: 'error', class: 'form-error', role: 'alert', hidden: '' }));
  return changed;
}

// The ids of the old fields were fixed, those of Vue are generated: a field still names its input, as the tests by
// label check.
function describeSection(section: Element): Markup | null {
  return describeMarkup(section, (name, value) => (name === 'id' || name === 'for' ? '(id)' : value));
}

describe('AccountsView', () => {
  it.each([
    { label: 'every account connected', accounts: CONNECTED, settings: FILLED },
    { label: 'nothing connected', accounts: NOTHING, settings: EMPTY },
    { label: 'no tool installed', accounts: MISSING, settings: EMPTY },
    { label: 'Claude Code signed in without details', accounts: NO_DETAILS, settings: FILLED },
    { label: 'Claude Code signed in with its plan only', accounts: PLAN_ONLY, settings: FILLED },
  ])('draws the markup of the old section, with the invisible changes, for $label', async ({ accounts, settings }) => {
    const { section } = await drawAccounts({ fetchAccounts: () => Promise.resolve(accounts) }, { settings });

    await screen.findByRole('heading', { name: 'Confluence' });

    expect(describeSection(section())).toEqual(
      describeSection(withInvisibleChanges(buildOldSection('en', { content: { accounts, settings } }))),
    );
  });

  it('draws the markup of the old section in French', async () => {
    const { section } = await drawAccounts({ fetchAccounts: () => Promise.resolve(CONNECTED) }, { language: 'fr' });

    await screen.findByRole('heading', { name: 'Confluence' });

    expect(describeSection(section())).toEqual(
      describeSection(withInvisibleChanges(buildOldSection('fr', { content: { accounts: CONNECTED, settings: FILLED } }))),
    );
  });

  it('says the accounts load, busy, until the main process answers, as the old section', async () => {
    const { call: fetchAccounts, answers } = answerWhenTold<[], AccountsSummary>();
    const { section } = await drawAccounts({ fetchAccounts });

    const loading = describeSection(section());
    answers[0]?.resolve(CONNECTED);

    expect(loading).toEqual(describeSection(withInvisibleChanges(buildOldSection('en', { content: 'loading' }))));
    await screen.findByRole('heading', { name: 'Confluence' });
  });

  it('says why the accounts could not be read, in place of the cards, as the old section', async () => {
    const { section } = await drawAccounts({ fetchAccounts: () => Promise.reject(KEYCHAIN) });

    await screen.findByRole('alert');

    expect(describeSection(section())).toEqual(
      describeSection(buildOldSection('en', { content: { error: 'The system keychain is not available: secrets cannot be saved.' } })),
    );
  });

  it('says it saves, then that it saved, under the form it saves, with the changes the user approved', async () => {
    const { call: updateSettings, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { section } = await drawAccounts({ fetchAccounts: () => Promise.resolve(NOTHING), updateSettings }, { settings: EMPTY });
    await screen.findByRole('heading', { name: 'Confluence' });

    await typeAndSave('Trello API key', '  new-key ');
    await vi.waitUntil(() => answers.length === 1);
    const saving = describeSection(section());
    answers[0]?.resolve({ ...EMPTY, trelloApiKey: 'new-key' });
    await within(findForm('Trello API key')).findByText('Saved.');

    const old = (state: OldState) => describeSection(withInvisibleChanges(buildOldSection('en', state)));
    expect({
      saving,
      saved: describeSection(section()),
      shown: screen.getByLabelText<HTMLInputElement>('Trello API key').value,
    }).toEqual({
      saving: old({ content: { accounts: NOTHING, settings: EMPTY }, statuses: { trello: 'Saving…' } }),
      // Approved: the token field says a token is saved only once the settings hold one. And the field shows the key
      // as saved, without the spaces around it.
      saved: old({ content: { accounts: NOTHING, settings: { ...EMPTY, trelloApiKey: 'new-key' } }, statuses: { trello: 'Saved.' } }),
      shown: 'new-key',
    });
    expect(updateSettings.mock.calls).toEqual([[{ trelloApiKey: 'new-key' }]]);
  });

  it('empties a token field once its token is saved, and says the settings hold it', async () => {
    const { devaim, section } = await drawAccounts(
      { fetchAccounts: () => Promise.resolve(NOTHING), updateSettings: vi.fn(answerSave(EMPTY)) },
      { settings: EMPTY },
    );
    await screen.findByRole('heading', { name: 'Confluence' });

    await typeAndSave('Figma personal access token', 'figd_token');

    await within(findForm('Figma personal access token')).findByText('Saved.');
    expect({
      markup: describeSection(section()),
      value: screen.getByLabelText<HTMLInputElement>('Figma personal access token').value,
    }).toEqual({
      markup: describeSection(
        withInvisibleChanges(
          buildOldSection('en', {
            content: { accounts: NOTHING, settings: EMPTY },
            statuses: { figma: 'Saved.' },
            tokensSaidSaved: ['figmaToken'],
          }),
        ),
      ),
      value: '',
    });
    expect(devaim.updateSettings.mock.calls).toEqual([[{ secrets: { figmaToken: 'figd_token' } }]]);
  });

  it('says why a save failed under its form, and keeps what the user typed', async () => {
    const { devaim, section } = await drawAccounts(
      { fetchAccounts: () => Promise.resolve(NOTHING), updateSettings: () => Promise.reject(KEYCHAIN) },
      { settings: EMPTY },
    );
    await screen.findByRole('heading', { name: 'Confluence' });

    await typeAndSave('Confluence email', 'me@acme.dev');

    await within(findForm('Confluence email')).findByText('The system keychain is not available: secrets cannot be saved.');
    expect({ markup: describeSection(section()), value: screen.getByLabelText<HTMLInputElement>('Confluence email').value }).toEqual({
      markup: describeSection(
        withInvisibleChanges(
          buildOldSection('en', {
            content: { accounts: NOTHING, settings: EMPTY },
            statuses: { confluence: 'The system keychain is not available: secrets cannot be saved.' },
          }),
        ),
      ),
      value: 'me@acme.dev',
    });
    expect(devaim.updateSettings.mock.calls).toEqual([[{ confluenceSiteUrl: '', confluenceEmail: 'me@acme.dev' }]]);
  });

  it('keeps the window where it is when a form is sent', async () => {
    await drawAccounts({ fetchAccounts: () => Promise.resolve(CONNECTED), updateSettings: vi.fn(answerSave(FILLED)) });
    await screen.findByRole('heading', { name: 'Confluence' });
    const sent = new Event('submit', { bubbles: true, cancelable: true });

    findForm('Trello API key').dispatchEvent(sent);

    expect(sent.defaultPrevented).toBe(true);
    await within(findForm('Trello API key')).findByText('Saved.');
  });

  it('keeps the cards while the log-out runs, with Log out unavailable, as the user approved, then shows the accounts it answers', async () => {
    const { call: logOutOfClaudeCode, answers } = answerWhenTold<[], AccountsSummary>();
    const { section } = await drawAccounts({ fetchAccounts: () => Promise.resolve(CONNECTED), logOutOfClaudeCode });
    await screen.findByRole('heading', { name: 'Confluence' });

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
    await vi.waitUntil(() => answers.length === 1);
    const loggingOut = describeSection(section());
    const isFocused = document.activeElement === screen.getByRole('button', { name: 'Log out' });
    answers[0]?.resolve(LOGGED_OUT);
    await screen.findByRole('button', { name: 'Log in' });

    const busyOld = withInvisibleChanges(buildOldSection('en', { content: { accounts: CONNECTED, settings: FILLED } }));
    busyOld.querySelector('.button-quiet')?.setAttribute('aria-disabled', 'true');
    expect({ loggingOut, isFocused, loggedOut: describeSection(section()) }).toEqual({
      loggingOut: describeSection(busyOld),
      isFocused: true,
      loggedOut: describeSection(withInvisibleChanges(buildOldSection('en', { content: { accounts: LOGGED_OUT, settings: FILLED } }))),
    });
  });

  it('says why the log-out failed in place of the cards, as the old section', async () => {
    const { section } = await drawAccounts({
      fetchAccounts: () => Promise.resolve(CONNECTED),
      logOutOfClaudeCode: () => Promise.reject(new Error('claude crashed')),
    });
    await screen.findByRole('heading', { name: 'Confluence' });

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));

    await screen.findByRole('alert');
    expect(describeSection(section())).toEqual(describeSection(buildOldSection('en', { content: { error: 'claude crashed' } })));
  });

  it('keeps the cards and what the user typed while it reads the accounts again, as the user approved', async () => {
    const { call: fetchAccounts, answers } = answerWhenTold<[], AccountsSummary>();
    const { app } = await drawAccounts({ fetchAccounts });
    answers[0]?.resolve(CONNECTED);
    await screen.findByRole('heading', { name: 'Confluence' });
    await fireEvent.update(screen.getByLabelText('Trello API key'), 'typed');

    void app.data.queryClient.invalidateQueries({ queryKey: ['settings', 'accounts'] });
    await vi.waitUntil(() => answers.length === 2);

    expect({
      cards: screen.getAllByRole('heading', { level: 3 }).length,
      loading: screen.queryByText('Loading your accounts…'),
      typed: screen.getByLabelText<HTMLInputElement>('Trello API key').value,
    }).toEqual({ cards: 6, loading: null, typed: 'typed' });
    answers[1]?.resolve(CONNECTED);
  });

  it.each([
    {
      account: 'Claude Code',
      accounts: { ...CONNECTED, claudeCode: { isInstalled: true, isLoggedIn: false } },
      kind: 'claude-login',
      steps: 'Follow the steps to sign in to Claude.',
    },
    {
      account: 'GitHub',
      accounts: { ...CONNECTED, github: { isInstalled: true, isLoggedIn: false } },
      kind: 'gh-login',
      steps: 'Follow the steps to sign in to GitHub.',
    },
  ])(
    'signs in to $account in the terminal under the cards, and reads the accounts again once the sign-in ends',
    async ({ accounts, kind, steps }) => {
      const fetchAccounts = vi.fn<() => Promise<AccountsSummary>>().mockResolvedValueOnce(accounts).mockResolvedValue(CONNECTED);
      const { devaim } = await drawAccounts({ fetchAccounts });
      await screen.findByRole('heading', { name: 'Confluence' });

      await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
      await vi.waitUntil(() => devaim.startTerminal.mock.calls.length === 1);
      const terminal = screen.getByRole('region', { name: 'Terminal' });
      const whileRunning = {
        steps: terminal.querySelector('p')?.textContent,
        isInputFocused: document.activeElement === within(terminal).getByRole('textbox'),
      };
      emitExit(devaim, kind);

      await vi.waitFor(() => {
        expect(fetchAccounts).toHaveBeenCalledTimes(2);
      });
      await vi.waitFor(() => {
        expect(screen.queryByRole('button', { name: 'Log in' })).toBeNull();
      });
      expect({ whileRunning, starts: devaim.startTerminal.mock.calls }).toEqual({
        whileRunning: { steps, isInputFocused: true },
        starts: [[{ projectId: null, kind, cols: 120, rows: 40 }]],
      });
    },
  );

  it('saves each form on its own', async () => {
    const { devaim } = await drawAccounts({ fetchAccounts: () => Promise.resolve(CONNECTED), updateSettings: vi.fn(answerSave(FILLED)) });
    await screen.findByRole('heading', { name: 'Confluence' });

    await typeAndSave('Confluence site URL', 'https://other.atlassian.net');

    await within(findForm('Confluence site URL')).findByText('Saved.');
    expect({
      sent: devaim.updateSettings.mock.calls,
      statuses: ['Figma personal access token', 'Trello API key'].map((label) => within(findForm(label)).getByRole('status').textContent),
    }).toEqual({
      sent: [[{ confluenceSiteUrl: 'https://other.atlassian.net', confluenceEmail: 'demo@acme.dev' }]],
      statuses: ['', ''],
    });
  });

  it('names each field by its label, and has no accessibility violation, loading, with the cards or an error', async () => {
    const { call: fetchAccounts, answers } = answerWhenTold<[], AccountsSummary>();
    const { host } = await drawAccounts({ fetchAccounts });
    const loading = await listAxeViolations(host);
    answers[0]?.resolve(CONNECTED);
    await screen.findByRole('heading', { name: 'Confluence' });
    const fields = [
      'Figma personal access token',
      'Trello API key',
      'Trello token',
      'Confluence site URL',
      'Confluence email',
      'Confluence API token',
    ].map((label) => screen.getByLabelText(label).tagName);

    expect({ loading, cards: await listAxeViolations(host), fields }).toEqual({
      loading: [],
      cards: [],
      fields: ['INPUT', 'INPUT', 'INPUT', 'INPUT', 'INPUT', 'INPUT'],
    });
  });
});

function emitExit(devaim: FakeDevaim, kind: string): void {
  devaim.emit('terminalExit', { sessionId: `global:${kind}`, launchId: 1, exitCode: 0 });
}
