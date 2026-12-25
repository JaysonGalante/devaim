import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InvokeApi, McpServerDraft, McpServerDraftProblem, McpServerSummary, RecommendedConnectorSummary } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type Text, type TranslationParams, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateMcpServer, generateRecommendedConnectors } from '#test-support/generators/connectors.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { mcpServersQuery, readConnectorsAgain } from '../../application/queries.ts';
import ConnectorsView from './ConnectorsView.vue';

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

const SENTRY = generateMcpServer({ name: 'sentry', target: 'https://mcp.sentry.dev/mcp', editTarget: 'https://mcp.sentry.dev/mcp' });
const LAST = generateMcpServer({
  name: 'last',
  type: 'local',
  target: 'npx last-mcp',
  editTarget: 'npx -y last-mcp',
  isEnabled: false,
  canAuthenticate: false,
});
const REPO = generateMcpServer({
  name: 'repo-tool',
  target: 'https://repo.example/mcp',
  editTarget: null,
  isEditable: false,
  sourcePath: '/git/app/opencode.json',
});
const ELSEWHERE = generateMcpServer({
  name: 'elsewhere',
  type: 'local',
  target: 'run-it',
  editTarget: null,
  isEditable: false,
  canAuthenticate: false,
});
const CLAUDE = generateMcpServer({
  name: 'claude-tool',
  origin: 'Claude Code',
  target: 'https://claude.example/mcp',
  editTarget: null,
  isEditable: false,
  canAuthenticate: false,
});
const SERVERS = [SENTRY, LAST, REPO, ELSEWHERE, CLAUDE];
const RECOMMENDED = generateRecommendedConnectors();

beforeEach(() => {
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
  // Nor does it refuse the focus to a disabled button, as browsers do: the focus must wait until the buttons of the
  // servers wait no more.
  const focus = Reflect.get<HTMLElement, 'focus'>(HTMLElement.prototype, 'focus');
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
    if (!(this instanceof HTMLButtonElement && this.disabled)) focus.call(this, options);
  });
});

afterEach(() => {
  document.head.replaceChildren();
});

async function drawConnectors(calls: Partial<InvokeApi> = {}, { language = 'en' }: { language?: Language } = {}) {
  const devaim = createFakeDevaim({
    listMcpServers: () => Promise.resolve(SERVERS),
    listRecommendedConnectors: () => Promise.resolve(RECOMMENDED),
    startTerminal: (request) => Promise.resolve({ sessionId: `global:${request.kind}`, launchId: 1, replay: '' }),
    stopTerminal: () => Promise.resolve(),
    writeTerminal: () => undefined,
    resizeTerminal: () => undefined,
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  const { host } = await app.mountScreen(ConnectorsView, {});
  return { app, devaim, host, section: () => host.firstElementChild as HTMLElement };
}

// Draws the section once the servers and the recommended connectors are read.
async function drawRead(calls: Partial<InvokeApi> = {}, options: { language?: Language } = {}) {
  const drawn = await drawConnectors(calls, options);
  await vi.waitFor(() => {
    expect(drawn.section().querySelector('[aria-busy]')).toBeNull();
  });
  return drawn;
}

function findList(): HTMLElement {
  return screen.getByRole('region', { name: 'MCP servers' });
}

function findButton(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function findField(form: HTMLElement, label: string): HTMLInputElement {
  return within(form).getByRole<HTMLInputElement>('textbox', { name: label });
}

function findCard(name: string): HTMLElement {
  return findAround(screen.getByRole('heading', { name }), 'article');
}

function findRecommended(name: string): HTMLElement {
  return findAround(screen.getByText(name), 'li');
}

function findAddForm(): HTMLFormElement {
  return findAround(findButton('Add the server'), 'form');
}

function findAround<Tag extends keyof HTMLElementTagNameMap>(inside: Element, tag: Tag): HTMLElementTagNameMap[Tag] {
  const found = inside.closest(tag);
  if (!found) throw new Error(`No ${tag} around the element.`);
  return found;
}

async function openEditForm(name: string): Promise<HTMLFormElement> {
  await userEvent.click(findButton(`Edit ${name}`));
  return screen.getByRole<HTMLFormElement>('form', { name: `Edit ${name}` });
}

async function fill(form: HTMLElement, { name, target }: Partial<McpServerDraft>): Promise<void> {
  if (name !== undefined) {
    await userEvent.clear(findField(form, 'Name'));
    if (name !== '') await userEvent.type(findField(form, 'Name'), name);
  }
  if (target !== undefined) {
    await userEvent.clear(findField(form, 'URL or command'));
    if (target !== '') await userEvent.type(findField(form, 'URL or command'), target);
  }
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

// The markup of the old section (settings/connectors-section.ts, deleted when the section moved to Vue), written from
// the old code and checked against the old section rendered in each state of this file, in English and French.
interface OldForm {
  // Once a save of the form started, the old form wrote on each field whether it was invalid, and its description,
  // even empty.
  readonly isSubmitted?: boolean;
  readonly invalid?: 'name' | 'target';
  readonly error?: Text | string;
  readonly status?: Text;
  readonly isSaving?: boolean;
}

interface OldState {
  readonly recommended?: readonly RecommendedConnectorSummary[] | 'loading' | { readonly error: string };
  readonly servers?: readonly McpServerSummary[] | 'loading' | { readonly error: string };
  readonly addForm?: OldForm;
  readonly editing?: { readonly name: string } & OldForm;
  readonly listError?: string;
  readonly listStatus?: Text;
  // While a server is deleted, the buttons of every card wait.
  readonly isBusy?: boolean;
}

function buildOldSection(
  language: Language,
  { recommended = RECOMMENDED, servers = SERVERS, addForm = {}, editing, listError, listStatus, isBusy = false }: OldState,
): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  const say = (message: Text | string) => (typeof message === 'string' ? message : render(message));
  const disabled = (isDisabled: boolean): Record<string, string> => (isDisabled ? { disabled: '' } : {});
  const button = (label: string, variant = '', attributes: Record<string, string> = {}) =>
    element('button', { class: `button${variant} button-small`, type: 'button', ...attributes }, label);
  const form = (
    prefix: string,
    { isSubmitted = false, invalid, error, status, isSaving = false }: OldForm,
    { label, submit, variant, hasStatus }: { label?: string; submit: string; variant: string; hasStatus: boolean },
  ) => {
    const errorId = `${prefix}-error`;
    const hintId = `${prefix}-target-hint`;
    const checked = (field: 'name' | 'target', hintIds: string[]): Record<string, string> =>
      isSubmitted
        ? { 'aria-invalid': String(invalid === field), 'aria-describedby': [...hintIds, ...(invalid === field ? [errorId] : [])].join(' ') }
        : hintIds.length > 0
          ? { 'aria-describedby': hintIds.join(' ') }
          : {};
    const input = (field: 'name' | 'target', hintIds: string[]) =>
      element('input', {
        id: `${prefix}-${field}`,
        class: 'input mono',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        ...checked(field, hintIds),
      });
    return element(
      'form',
      { class: 'settings-form', ...(label === undefined ? {} : { 'aria-label': label }) },
      element(
        'div',
        { class: 'field' },
        element('label', { class: 'field-label', for: `${prefix}-name` }, t('common.name')),
        input('name', []),
      ),
      element(
        'div',
        { class: 'field' },
        element('label', { class: 'field-label', for: `${prefix}-target` }, t('settings.connectors.target')),
        input('target', [hintId]),
        element('p', { id: hintId, class: 'field-hint' }, t('settings.connectors.targetHint')),
      ),
      error === undefined
        ? element('p', { id: errorId, class: 'form-error', role: 'alert', hidden: '' })
        : element('p', { id: errorId, class: 'form-error', role: 'alert' }, say(error)),
      hasStatus ? element('p', { class: 'field-hint', role: 'status' }, status === undefined ? null : say(status)) : null,
      element(
        'div',
        { class: 'form-actions' },
        element('button', { class: `button${variant} button-small`, type: 'submit', ...disabled(isSaving) }, submit),
        label === undefined ? null : button(t('common.cancel'), ' button-quiet'),
      ),
    );
  };
  const card = (server: McpServerSummary) => {
    const isWaiting = isBusy || editing !== undefined;
    const buttons = [
      server.canAuthenticate ? button(t('settings.connectors.logIn'), '', disabled(isWaiting)) : null,
      server.isEditable
        ? button(t('common.edit'), '', {
            'aria-label': t('settings.connectors.editLabel', { name: server.name }),
            ...disabled(isWaiting),
            'data-connector-edit': server.name,
          })
        : null,
      server.isEditable
        ? button(t('common.delete'), ' button-danger-quiet', {
            'aria-label': t('settings.connectors.deleteLabel', { name: server.name }),
            ...disabled(isWaiting),
            'data-connector-delete': server.name,
          })
        : null,
    ].filter((child) => child !== null);
    const source =
      server.origin === 'Claude Code'
        ? t('settings.connectors.claudeCodeServer')
        : server.isEditable
          ? null
          : server.sourcePath
            ? t('settings.connectors.otherConfigServer', { path: server.sourcePath })
            : t('settings.connectors.otherConfigServerUnknown');
    return element(
      'article',
      { class: 'card connector-card' },
      element(
        'div',
        { class: 'card-header' },
        element('h3', { class: 'card-title' }, server.name),
        element(
          'span',
          { class: 'pill kind-mcp' },
          t(server.type === 'remote' ? 'settings.connectors.remote' : 'settings.connectors.local'),
        ),
        element('span', { class: 'pill' }, server.origin),
        element(
          'span',
          { class: server.isEnabled ? 'pill tone-success' : 'pill tone-neutral' },
          t(server.isEnabled ? 'settings.connectors.on' : 'settings.connectors.off'),
        ),
        buttons.length > 0 ? element('div', { class: 'toolbar-actions' }, ...buttons) : null,
      ),
      element('p', { class: 'mono muted connector-target' }, server.target),
      source === null ? null : element('p', { class: 'field-hint' }, source),
    );
  };
  const editCard = (server: McpServerSummary, state: OldForm) => {
    const title = t('settings.connectors.editServerTitle', { name: server.name });
    return element(
      'article',
      { class: 'card connector-card' },
      element('div', { class: 'card-header' }, element('h3', { class: 'card-title' }, title)),
      form('edit-mcp-server', state, { label: title, submit: t('common.save'), variant: ' button-primary', hasStatus: false }),
    );
  };
  const recommendedContent = () => {
    if (recommended === 'loading') return element('p', { class: 'muted' }, t('shared.blocks.loading'));
    if ('error' in recommended) return element('p', { class: 'form-error', role: 'alert' }, recommended.error);
    return element(
      'section',
      { class: 'card' },
      element('div', { class: 'card-header' }, element('h3', { class: 'card-title' }, t('settings.connectors.recommendedTitle'))),
      element('p', { class: 'field-hint' }, t('settings.connectors.browserHint')),
      element(
        'ul',
        { class: 'connector-list' },
        ...recommended.map((connector) =>
          element(
            'li',
            { class: 'connector' },
            element(
              'span',
              { class: 'connector-text' },
              element('span', { class: 'connector-name' }, t(connector.name)),
              element('span', { class: 'muted' }, t(connector.description)),
            ),
            connector.isAdded
              ? element('span', { class: 'pill tone-success' }, t('settings.connectors.added'))
              : button(t('settings.connectors.add')),
          ),
        ),
      ),
    );
  };
  const listContent = () => {
    if (servers === 'loading') return [element('p', { class: 'muted' }, t('settings.connectors.loading'))];
    if ('error' in servers) return [element('p', { class: 'form-error', role: 'alert' }, servers.error)];
    if (servers.length === 0) return [element('p', { class: 'muted' }, t('settings.connectors.empty'))];
    return servers.map((server) => (editing?.name === server.name ? editCard(server, editing) : card(server)));
  };
  return element(
    'div',
    { class: 'settings-section' },
    element('div', { class: 'card-header' }, element('h2', { class: 'settings-section-title' }, t('common.connectors'))),
    element('p', { class: 'muted' }, t('settings.connectors.description')),
    element('div', recommended === 'loading' ? { 'aria-busy': 'true' } : {}, recommendedContent()),
    element(
      'section',
      { class: 'card' },
      element('div', { class: 'card-header' }, element('h3', { class: 'card-title' }, t('settings.connectors.addServerTitle'))),
      form('mcp-server', addForm, { submit: t('settings.connectors.addServer'), variant: '', hasStatus: true }),
    ),
    listError === undefined
      ? element('p', { class: 'form-error', role: 'alert', hidden: '' })
      : element('p', { class: 'form-error', role: 'alert' }, listError),
    element('p', { class: 'field-hint', role: 'status' }, listStatus === undefined ? null : render(listStatus)),
    element(
      'section',
      {
        class: 'connector-table',
        tabindex: '-1',
        'aria-label': t('settings.connectors.listLabel'),
        ...(servers === 'loading' ? { 'aria-busy': 'true' } : {}),
      },
      ...listContent(),
    ),
    element(
      'div',
      { class: 'inline-terminal-block', role: 'region', 'aria-label': t('shared.terminal.inlineLabel'), hidden: '' },
      element('p', { class: 'field-hint', hidden: '' }),
      element('div', { class: 'inline-terminal' }),
    ),
  );
}

function element(tag: string, attributes: Record<string, string> = {}, ...children: Array<Node | string | null>): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.append(...children.filter((child): child is Node | string => child !== null && child !== ''));
  return created;
}

// The ids of the old section were fixed, those of Vue are generated: each id becomes its place among the ids of the
// section, and each reference the place of the id it names, so that which text names or describes a field, and in
// which order, is compared. Vue writes the classes a component is given after or before its own: the order changes
// nothing.
const ID_REFERENCES = new Set(['for', 'aria-labelledby', 'aria-describedby']);

function describeSection(section: Element): Markup | null {
  const places = new Map([...section.querySelectorAll('[id]')].map((element, index) => [element.id, `#${String(index)}`]));
  return describeMarkup(section, (name, value) => {
    if (name === 'id') return places.get(value) ?? '#?';
    if (ID_REFERENCES.has(name))
      return value === ''
        ? ''
        : value
            .split(' ')
            .map((id) => places.get(id) ?? `missing ${id}`)
            .join(' ');
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

const NAME_TAKEN = text('errors.connectors.nameTaken', { name: 'last' });
const BARE_HOST = text('errors.connectors.bareHost', { target: 'docs.example/mcp' });
const DOCS = generateMcpServer({ name: 'docs', target: 'https://docs.example/mcp', editTarget: 'https://docs.example/mcp' });
const SAVED = text('settings.connectors.serverSaved', { name: 'sentry' });
const DELETED = text('settings.connectors.serverDeleted', { name: 'last' });
const AFTER_DELETION = [SENTRY, REPO, ELSEWHERE, CLAUDE];
const ADDED_FORM: OldForm = { isSubmitted: true, status: text('settings.connectors.serverAdded', { name: 'docs' }) };
const CHROME_ADDED = generateRecommendedConnectors({ isChromeAdded: true });

// The states of the old section that the tests of this file draw, by the name a capture of the old section gave them. The
// builder drew each of them as the old section did, in English and French, before the old section was deleted.
const OLD_STATES = {
  loading: { recommended: 'loading', servers: 'loading' },
  readFailed: { recommended: { error: 'The recommended connectors are unknown.' }, servers: { error: 'OpenCode did not answer.' } },
  empty: { servers: [] },
  list: {},
  editing: { editing: { name: 'sentry' } },
  editSaving: { editing: { name: 'sentry', isSubmitted: true, isSaving: true } },
  editRefused: { editing: { name: 'sentry', isSubmitted: true, invalid: 'name', error: NAME_TAKEN } },
  editFailed: { editing: { name: 'sentry', isSubmitted: true, error: 'The disk is full.' } },
  editCancelled: {},
  saved: { listStatus: SAVED },
  deleting: { isBusy: true },
  deleteKept: {},
  deleteFailed: { listError: 'The disk is full.' },
  deleted: { servers: AFTER_DELETION, listStatus: DELETED },
  adding: { servers: AFTER_DELETION, listStatus: DELETED, addForm: { isSubmitted: true, isSaving: true } },
  addRefused: { servers: AFTER_DELETION, listStatus: DELETED, addForm: { isSubmitted: true, invalid: 'target', error: BARE_HOST } },
  added: { servers: [...AFTER_DELETION, DOCS], addForm: ADDED_FORM },
} satisfies Record<string, OldState>;

// What the Vue section changes that no one sees: the fields of BaseField each hold a hidden error line, between the
// field and its hint, and leave out whether they are invalid until they are, as an empty description; the recommended
// connectors hold a hidden error line above them; the data attributes the old section found its buttons again by are
// gone.
function withInvisibleChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  for (const button of changed.querySelectorAll('button')) {
    button.removeAttribute('data-connector-edit');
    button.removeAttribute('data-connector-delete');
  }
  for (const [index, input] of [...changed.querySelectorAll('input')].entries()) {
    if (input.getAttribute('aria-invalid') === 'false') input.removeAttribute('aria-invalid');
    if (input.getAttribute('aria-describedby') === '') input.removeAttribute('aria-describedby');
    input.after(element('p', { id: `field-error-${String(index)}`, class: 'form-error', role: 'alert', hidden: '' }));
  }
  changed.children[2]?.querySelector(':scope > section.card')?.before(element('p', { class: 'form-error', role: 'alert', hidden: '' }));
  return changed;
}

interface Approved {
  // While the servers or the recommended connectors are read again, what they show stays, their area busy.
  readonly isReadingServers?: boolean;
  readonly isReadingRecommended?: boolean;
  // While the recommended connector at that place is added: its Add keeps the focus, busy, the others wait, and their
  // area is busy.
  readonly addingRecommended?: number;
  // Why the last add of a recommended connector failed, above them, which stay.
  readonly recommendedFailure?: string;
}

// What the user approved: the button of a form keeps the focus while it saves, unavailable rather than disabled; the
// servers and the recommended connectors stay while they are read again or one is added, busy; why an add of a
// recommended connector failed shows above them.
function withApprovedChanges(
  section: HTMLElement,
  { isReadingServers, isReadingRecommended, addingRecommended, recommendedFailure }: Approved = {},
): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  for (const submit of changed.querySelectorAll('form button[type="submit"][disabled]')) {
    submit.removeAttribute('disabled');
    submit.setAttribute('aria-disabled', 'true');
  }
  const recommended = changed.children[2] as HTMLElement;
  if (isReadingServers) changed.querySelector('.connector-table')?.setAttribute('aria-busy', 'true');
  if (isReadingRecommended || addingRecommended !== undefined) recommended.setAttribute('aria-busy', 'true');
  if (addingRecommended !== undefined) {
    for (const [index, item] of [...recommended.querySelectorAll('li')].entries()) {
      const add = item.querySelector('button');
      if (index === addingRecommended) add?.setAttribute('aria-disabled', 'true');
      else add?.setAttribute('disabled', '');
    }
  }
  if (recommendedFailure !== undefined) {
    const alert = recommended.querySelector(':scope > p.form-error');
    alert?.removeAttribute('hidden');
    alert?.append(recommendedFailure);
  }
  return changed;
}

function describeOld(state: OldState, approved: Approved = {}, language: Language = 'en') {
  return describeSection(withApprovedChanges(withInvisibleChanges(buildOldSection(language, state)), approved));
}

describe('ConnectorsView', () => {
  describe('draws the markup of the old section', () => {
    it.each(['en', 'fr'] as const)('while it reads the servers and the recommended connectors, busy, in %s', async (language) => {
      const servers = answerWhenTold<[], McpServerSummary[]>();
      const recommended = answerWhenTold<[], RecommendedConnectorSummary[]>();
      const { section } = await drawConnectors({ listMcpServers: servers.call, listRecommendedConnectors: recommended.call }, { language });

      expect(describeSection(section())).toEqual(describeOld(OLD_STATES.loading, {}, language));
    });

    it.each(['en', 'fr'] as const)('with why each read failed in its place, in %s', async (language) => {
      const { section } = await drawRead(
        {
          listMcpServers: () => Promise.reject(new Error('OpenCode did not answer.')),
          listRecommendedConnectors: () => Promise.reject(new Error('The recommended connectors are unknown.')),
        },
        { language },
      );

      expect(describeSection(section())).toEqual(describeOld(OLD_STATES.readFailed, {}, language));
    });

    it('with no server yet', async () => {
      const { section } = await drawRead({ listMcpServers: () => Promise.resolve([]) });

      expect(describeSection(section())).toEqual(describeOld(OLD_STATES.empty));
    });

    it.each(['en', 'fr'] as const)(
      'with a card for each server: remote or local, its config, on or off, its buttons, and where to change it, in %s',
      async (language) => {
        const { section } = await drawRead({}, { language });

        expect({ markup: describeSection(section()), isFocusOnPage: document.activeElement === document.body }).toEqual({
          markup: describeOld(OLD_STATES.list, {}, language),
          isFocusOnPage: true,
        });
      },
    );
  });

  it('follows the servers live: a server the cache gets shows at once', async () => {
    const { app, devaim, section } = await drawRead();

    app.data.queryClient.setQueryData(mcpServersQuery(devaim).queryKey, AFTER_DELETION);
    await vi.waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'last' })).toBeNull();
    });

    expect(describeSection(section())).toEqual(describeOld({ servers: AFTER_DELETION }));
  });

  describe('the form that edits a server', () => {
    it('shows in place of its card, with the focus on its Name field, the server in its fields, and the other buttons waiting', async () => {
      const { section } = await drawRead();

      const form = await openEditForm('sentry');

      expect({
        markup: describeSection(section()),
        isNameFocused: document.activeElement === findField(form, 'Name'),
        values: [findField(form, 'Name').value, findField(form, 'URL or command').value],
      }).toEqual({ markup: describeOld(OLD_STATES.editing), isNameFocused: true, values: ['sentry', 'https://mcp.sentry.dev/mcp'] });
    });

    it('shows the URL or the command as the config writes it, which the card shortens', async () => {
      await drawRead();

      const form = await openEditForm('last');

      expect(findField(form, 'URL or command').value).toBe('npx -y last-mcp');
    });

    it.each([
      { way: 'Cancel', close: (form: HTMLFormElement) => userEvent.click(within(form).getByRole('button', { name: 'Cancel' })) },
      { way: 'Escape', close: (form: HTMLFormElement) => userEvent.type(findField(form, 'URL or command'), '{Escape}') },
    ])('closes on $way, the focus back on Edit, as the old section', async ({ close }) => {
      const updateMcpServer = vi.fn();
      const { section } = await drawRead({ updateMcpServer });
      const form = await openEditForm('sentry');
      await fill(form, { name: 'renamed' });

      await close(form);

      expect({
        markup: describeSection(section()),
        isEditFocused: await waitForFocus(() => findButton('Edit sentry')),
        saves: updateMcpServer.mock.calls.length,
      }).toEqual({ markup: describeOld(OLD_STATES.editCancelled), isEditFocused: true, saves: 0 });
    });

    it('says why the main process refused a field, on the field, which takes the focus, and keeps what the user typed', async () => {
      const problem: McpServerDraftProblem = { field: 'name', message: NAME_TAKEN };
      const updateMcpServer = vi.fn().mockResolvedValue(problem);
      const { section } = await drawRead({ updateMcpServer });
      const form = await openEditForm('sentry');
      await fill(form, { name: 'last' });
      // What a screen reader says as the field takes the focus: it must be invalid and described by then.
      const onFocus: Array<string | null> = [];
      findField(form, 'Name').addEventListener('focus', ({ target }) => {
        onFocus.push((target as HTMLInputElement).getAttribute('aria-invalid'));
      });
      await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

      const name = await screen.findByRole('textbox', {
        name: 'Name',
        description: 'The OpenCode config already has a server named last.',
      });
      expect({
        markup: describeSection(section()),
        isNameFocused: await waitForFocus(() => name),
        onFocus,
        isTargetInvalid: findField(form, 'URL or command').hasAttribute('aria-invalid'),
        values: [findField(form, 'Name').value, findField(form, 'URL or command').value],
        saved: updateMcpServer.mock.calls,
      }).toEqual({
        markup: describeOld(OLD_STATES.editRefused),
        isNameFocused: true,
        onFocus: ['true'],
        isTargetInvalid: false,
        values: ['last', 'https://mcp.sentry.dev/mcp'],
        saved: [['sentry', { name: 'last', target: 'https://mcp.sentry.dev/mcp' }]],
      });
    });

    it('keeps the focus on Save while it saves, as the user approved, and says why the save failed, in a new alert each time', async () => {
      const update = answerWhenTold<[string, McpServerDraft], McpServerDraftProblem | null>();
      const { section } = await drawRead({ updateMcpServer: update.call });
      const form = await openEditForm('sentry');
      await fill(form, { name: 'last' });
      const save = within(form).getByRole('button', { name: 'Save' });
      await userEvent.click(save);
      const saving = { markup: describeSection(section()), isSaveFocused: document.activeElement === save };

      update.answers[0]?.reject(new Error('The disk is full.'));
      const alert = await within(form).findByRole('alert');
      const failed = { markup: describeSection(section()), isSaveFocused: document.activeElement === save };
      await userEvent.click(save);
      update.answers[1]?.reject(new Error('The disk is full.'));
      await vi.waitFor(() => {
        expect(within(form).getByRole('alert')).not.toBe(alert);
      });

      expect({ saving, failed }).toEqual({
        saving: { markup: describeOld(OLD_STATES.editSaving), isSaveFocused: true },
        failed: { markup: describeOld(OLD_STATES.editFailed), isSaveFocused: true },
      });
    });

    it('closes once saved, says so above the servers, and gives the focus to Edit of the server under its new name', async () => {
      const updateMcpServer = vi.fn().mockResolvedValue(null);
      const renamed = { ...SENTRY, name: 'sentry-prod' };
      const listMcpServers = vi
        .fn()
        .mockResolvedValueOnce(SERVERS)
        .mockResolvedValue([renamed, ...SERVERS.slice(1)]);
      await drawRead({ updateMcpServer, listMcpServers });
      const form = await openEditForm('sentry');
      await fill(form, { name: 'sentry-prod' });

      await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

      expect({
        isEditFocused: await waitForFocus(() => findButton('Edit sentry-prod')),
        status: screen.getAllByRole('status').map((status) => status.textContent),
        forms: screen.queryAllByRole('form').length,
      }).toEqual({
        isEditFocused: true,
        status: [
          '',
          'Saved sentry-prod. Running agents keep their current connectors. The change applies the next time an agent or review starts.',
        ],
        forms: 0,
      });
    });

    it('draws the old section once saved under the same name', async () => {
      const { section } = await drawRead({ updateMcpServer: vi.fn().mockResolvedValue(null) });
      const form = await openEditForm('sentry');
      await fill(form, { target: 'https://mcp.sentry.dev/mcp/v2' });

      await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

      expect({ isEditFocused: await waitForFocus(() => findButton('Edit sentry')), markup: describeSection(section()) }).toEqual({
        isEditFocused: true,
        markup: describeOld(OLD_STATES.saved),
      });
    });

    it('keeps what the user typed while the server changes, and shows the server in the fields left untouched', async () => {
      const { app, devaim } = await drawRead();
      const form = await openEditForm('sentry');
      await fill(form, { name: 'sentry-prod' });

      app.data.queryClient.setQueryData(mcpServersQuery(devaim).queryKey, [
        { ...SENTRY, editTarget: 'https://sentry.acme.dev/mcp' },
        ...SERVERS.slice(1),
      ]);
      await vi.waitFor(() => {
        expect(findField(form, 'URL or command').value).toBe('https://sentry.acme.dev/mcp');
      });

      expect(findField(form, 'Name').value).toBe('sentry-prod');
    });

    it('stays open, with what the user typed, while the servers are read again, as the user approved', async () => {
      const servers = answerWhenTold<[], McpServerSummary[]>();
      const recommended = answerWhenTold<[], RecommendedConnectorSummary[]>();
      const { app, section } = await drawConnectors({ listMcpServers: servers.call, listRecommendedConnectors: recommended.call });
      servers.answers[0]?.resolve(SERVERS);
      recommended.answers[0]?.resolve(RECOMMENDED);
      await screen.findByRole('button', { name: 'Edit sentry' });
      const form = await openEditForm('sentry');
      await fill(form, { target: 'https://sentry.acme.dev/mcp' });

      const reading = readConnectorsAgain(app.data.queryClient);
      await vi.waitFor(() => {
        expect(findList().getAttribute('aria-busy')).toBe('true');
      });
      const markup = describeSection(section());
      servers.answers[1]?.resolve(SERVERS);
      recommended.answers[1]?.resolve(RECOMMENDED);
      await reading;

      expect({
        markup,
        values: [findField(form, 'Name').value, findField(form, 'URL or command').value],
        isFocused: form.contains(document.activeElement),
      }).toEqual({
        markup: describeOld(OLD_STATES.editing, { isReadingServers: true, isReadingRecommended: true }),
        values: ['sentry', 'https://sentry.acme.dev/mcp'],
        isFocused: true,
      });
    });
  });

  describe('the deletion of a server', () => {
    it('keeps every button waiting while the main process asks the user, then the focus on Delete when the user does not confirm', async () => {
      const remove = answerWhenTold<[string], boolean>();
      const { section } = await drawRead({ deleteMcpServer: remove.call });

      await userEvent.click(findButton('Delete last'));
      await vi.waitFor(() => {
        expect(findButton('Delete last').disabled).toBe(true);
      });
      // A browser takes the focus from a button that turns disabled; happy-dom keeps it there, and refuses to blur it.
      findList().focus();
      const deleting = describeSection(section());
      remove.answers[0]?.resolve(false);

      expect({
        deleting,
        isDeleteFocused: await waitForFocus(() => findButton('Delete last')),
        markup: describeSection(section()),
      }).toEqual({
        deleting: describeOld(OLD_STATES.deleting),
        isDeleteFocused: true,
        markup: describeOld(OLD_STATES.deleteKept),
      });
    });

    it.each([
      { name: 'fails', next: () => Promise.reject(new Error('OpenCode did not answer.')) },
      { name: 'no longer holds the server', next: () => Promise.resolve(SERVERS.slice(1)) },
    ])(
      'gives the focus to the list, as the user chose, when a failed save closes its form, as the read after it $name',
      async ({ next }) => {
        const listMcpServers = vi.fn().mockResolvedValueOnce(SERVERS).mockImplementationOnce(next).mockResolvedValue(SERVERS);
        await drawRead({ listMcpServers, updateMcpServer: vi.fn().mockRejectedValue(new Error('The disk is full.')) });
        const form = await openEditForm('sentry');

        await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

        expect(await waitForFocus(findList)).toBe(true);
      },
    );

    it('leaves the focus where the user put it when a save fails after the user closed its form', async () => {
      const update = answerWhenTold<[string, McpServerDraft], McpServerDraftProblem | null>();
      await drawRead({ updateMcpServer: update.call });
      const form = await openEditForm('sentry');
      await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
      await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
      const name = findField(findAddForm(), 'Name');
      name.focus();

      update.answers[0]?.reject(new Error('The disk is full.'));
      await screen.findByText('The disk is full.');

      expect(document.activeElement).toBe(name);
    });

    it('says above the servers why a save failed once its form closed, as the user approved', async () => {
      const update = answerWhenTold<[string, McpServerDraft], McpServerDraftProblem | null>();
      const { section } = await drawRead({ updateMcpServer: update.call });
      const form = await openEditForm('sentry');
      await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
      await userEvent.type(findField(form, 'URL or command'), '{Escape}');

      update.answers[0]?.reject(new Error('The disk is full.'));

      await within(section()).findByRole('alert');
      expect(describeSection(section())).toEqual(describeOld({ listError: 'The disk is full.' }));
    });

    it('says why the deletion failed above the servers, in a new alert each time, and gives the focus back to Delete', async () => {
      const remove = answerWhenTold<[string], boolean>();
      const { section } = await drawRead({ deleteMcpServer: remove.call });
      await userEvent.click(findButton('Delete last'));
      // A browser takes the focus from a button that turns disabled; happy-dom keeps it there, and refuses to blur it.
      findList().focus();
      remove.answers[0]?.reject(new Error('The disk is full.'));
      const alert = await within(section()).findByRole('alert');
      const failed = { isDeleteFocused: await waitForFocus(() => findButton('Delete last')), markup: describeSection(section()) };

      await userEvent.click(findButton('Delete last'));
      remove.answers[1]?.reject(new Error('The disk is full.'));
      await vi.waitFor(() => {
        expect(within(section()).getByRole('alert')).not.toBe(alert);
      });

      expect(failed).toEqual({ markup: describeOld(OLD_STATES.deleteFailed), isDeleteFocused: true });
    });

    it.each([
      { name: 'as one devaim can no longer change', servers: [SENTRY, { ...LAST, isEditable: false }, REPO] },
      { name: 'as gone', servers: [SENTRY, REPO] },
    ])('gives the focus to the list when a failed deletion reads its server again $name', async ({ servers }) => {
      const remove = answerWhenTold<[string], boolean>();
      const listMcpServers = vi.fn().mockResolvedValueOnce(SERVERS).mockResolvedValue(servers);
      await drawRead({ deleteMcpServer: remove.call, listMcpServers });
      await userEvent.click(findButton('Delete last'));
      // A browser takes the focus from a button that turns disabled; happy-dom keeps it there, and refuses to blur it.
      findField(findAddForm(), 'Name').focus();

      remove.answers[0]?.reject(new Error('The disk is full.'));

      expect(await waitForFocus(findList)).toBe(true);
    });

    it('says what it deleted above the servers once read again, and gives the focus to the first button of the server in its place', async () => {
      const listMcpServers = vi.fn().mockResolvedValueOnce(SERVERS).mockResolvedValue(AFTER_DELETION);
      const { section } = await drawRead({ deleteMcpServer: vi.fn().mockResolvedValue(true), listMcpServers });

      await userEvent.click(findButton('Delete last'));

      expect({
        isLogInFocused: await waitForFocus(() => within(findCard('repo-tool')).getByRole('button', { name: 'Log in' })),
        markup: describeSection(section()),
      }).toEqual({ isLogInFocused: true, markup: describeOld(OLD_STATES.deleted) });
    });

    it('gives the focus to the list once the last server is deleted', async () => {
      const listMcpServers = vi.fn().mockResolvedValueOnce([SENTRY]).mockResolvedValue([]);
      await drawRead({ deleteMcpServer: vi.fn().mockResolvedValue(true), listMcpServers });

      await userEvent.click(findButton('Delete sentry'));

      expect(await waitForFocus(findList)).toBe(true);
    });
  });

  describe('the form that adds a server', () => {
    it('keeps the focus on Add the server while it adds, as the user approved, and says why the main process refused a field, which takes the focus', async () => {
      const add = answerWhenTold<[McpServerDraft], McpServerDraftProblem | null>();
      const deleteMcpServer = vi.fn().mockResolvedValue(true);
      const listMcpServers = vi.fn().mockResolvedValueOnce(SERVERS).mockResolvedValue(AFTER_DELETION);
      const { section } = await drawRead({ addMcpServer: add.call, deleteMcpServer, listMcpServers });
      await userEvent.click(findButton('Delete last'));
      await screen.findByText(render(DELETED));
      await fill(findAddForm(), { name: 'docs', target: 'docs.example/mcp' });
      const submit = findButton('Add the server');
      await userEvent.click(submit);
      const adding = { markup: describeSection(section()), isAddFocused: document.activeElement === submit };

      add.answers[0]?.resolve({ field: 'target', message: BARE_HOST });
      const target = await screen.findByRole('textbox', {
        name: 'URL or command',
        description: `${render(text('settings.connectors.targetHint'))} ${render(BARE_HOST)}`,
      });

      expect({
        adding,
        markup: describeSection(section()),
        isTargetFocused: await waitForFocus(() => target),
        calls: add.call.mock.calls,
      }).toEqual({
        adding: { markup: describeOld(OLD_STATES.adding), isAddFocused: true },
        markup: describeOld(OLD_STATES.addRefused),
        isTargetFocused: true,
        calls: [[{ name: 'docs', target: 'docs.example/mcp' }]],
      });
    });

    it('says why the add failed, keeps what the user typed, then says which server it added, and empties the form', async () => {
      const addMcpServer = vi.fn().mockRejectedValueOnce(new Error('The disk is full.')).mockResolvedValue(null);
      // A failed add reads the servers again, as every failed change does.
      const listMcpServers = vi
        .fn()
        .mockResolvedValueOnce(AFTER_DELETION)
        .mockResolvedValueOnce(AFTER_DELETION)
        .mockResolvedValue([...AFTER_DELETION, DOCS]);
      const { section } = await drawRead({ addMcpServer, listMcpServers });
      await fill(findAddForm(), { name: 'docs', target: 'https://docs.example/mcp' });
      await userEvent.click(findButton('Add the server'));
      await within(findAddForm()).findByRole('alert');
      const failed = {
        markup: describeSection(section()),
        values: [findField(findAddForm(), 'Name').value, findField(findAddForm(), 'URL or command').value],
        isAddFocused: document.activeElement === findButton('Add the server'),
      };

      await userEvent.click(findButton('Add the server'));
      await screen.findByText('Added docs.');

      expect({
        failed,
        markup: describeSection(section()),
        values: [findField(findAddForm(), 'Name').value, findField(findAddForm(), 'URL or command').value],
      }).toEqual({
        failed: {
          markup: describeOld({ servers: AFTER_DELETION, addForm: { isSubmitted: true, error: 'The disk is full.' } }),
          values: ['docs', 'https://docs.example/mcp'],
          isAddFocused: true,
        },
        markup: describeOld(OLD_STATES.added),
        values: ['', ''],
      });
    });

    it('closes the form that edits a server, and forgets what the last deletion did, once it adds one', async () => {
      const listMcpServers = vi.fn().mockResolvedValueOnce(SERVERS).mockResolvedValue(AFTER_DELETION);
      await drawRead({ addMcpServer: vi.fn().mockResolvedValue(null), deleteMcpServer: vi.fn().mockResolvedValue(true), listMcpServers });
      await userEvent.click(findButton('Delete last'));
      await screen.findByText(render(DELETED));
      await openEditForm('sentry');
      await fill(findAddForm(), { name: 'docs', target: 'https://docs.example/mcp' });

      await userEvent.click(findButton('Add the server'));
      await screen.findByText('Added docs.');

      expect({ forms: screen.queryAllByRole('form').length, deleted: screen.queryByText(render(DELETED)) }).toEqual({
        forms: 0,
        deleted: null,
      });
    });
  });

  describe('the recommended connectors', () => {
    it('keep, while one is added, as the user approved: its Add busy with the focus, the others waiting, then Added', async () => {
      const add = answerWhenTold<[string], RecommendedConnectorSummary[]>();
      const { section } = await drawRead({
        addRecommendedConnector: add.call,
        listRecommendedConnectors: () => Promise.resolve(generateRecommendedConnectors({ isPlaywrightAdded: false })),
      });
      const addChrome = within(findRecommended('Chrome (DevTools)')).getByRole('button', { name: 'Add' });

      await userEvent.click(addChrome);
      const adding = { markup: describeSection(section()), isFocused: document.activeElement === addChrome };
      add.answers[0]?.resolve(generateRecommendedConnectors({ isPlaywrightAdded: false, isChromeAdded: true }));

      await vi.waitFor(() => {
        expect(within(findRecommended('Chrome (DevTools)')).queryByText('Added')).not.toBeNull();
      });
      expect({ adding, calls: add.call.mock.calls }).toEqual({
        adding: {
          markup: describeOld({ recommended: generateRecommendedConnectors({ isPlaywrightAdded: false }) }, { addingRecommended: 1 }),
          isFocused: true,
        },
        calls: [['chrome-devtools']],
      });
    });

    it('stay, and say why an add failed above them, as the user approved, until they are read again', async () => {
      const addRecommendedConnector = vi.fn().mockRejectedValue(new Error('The OpenCode config is read-only.'));
      const { app, section } = await drawRead({ addRecommendedConnector });

      await userEvent.click(findButton('Add'));
      const alert = await screen.findByRole('alert');
      const failed = describeSection(section());
      await userEvent.click(findButton('Add'));
      await vi.waitFor(() => {
        expect(screen.getByRole('alert')).not.toBe(alert);
      });
      await readConnectorsAgain(app.data.queryClient);

      expect({ failed, read: describeSection(section()) }).toEqual({
        failed: describeOld(OLD_STATES.list, { recommendedFailure: 'The OpenCode config is read-only.' }),
        read: describeOld(OLD_STATES.list),
      });
    });
  });

  it('keeps the servers and the recommended connectors while it reads them again, busy, as the user approved', async () => {
    const servers = answerWhenTold<[], McpServerSummary[]>();
    const recommended = answerWhenTold<[], RecommendedConnectorSummary[]>();
    const { app, section } = await drawConnectors({ listMcpServers: servers.call, listRecommendedConnectors: recommended.call });
    servers.answers[0]?.resolve(SERVERS);
    recommended.answers[0]?.resolve(RECOMMENDED);
    await screen.findByRole('heading', { name: 'sentry' });
    await screen.findByText('Browser (Playwright)');

    const reading = readConnectorsAgain(app.data.queryClient);
    await vi.waitFor(() => {
      expect(findList().getAttribute('aria-busy')).toBe('true');
    });
    const whileReading = describeSection(section());
    servers.answers[1]?.resolve(AFTER_DELETION);
    recommended.answers[1]?.resolve(CHROME_ADDED);
    await reading;

    expect({ whileReading, read: describeSection(section()) }).toEqual({
      whileReading: describeOld(OLD_STATES.list, { isReadingServers: true, isReadingRecommended: true }),
      read: describeOld({ recommended: CHROME_ADDED, servers: AFTER_DELETION }),
    });
  });

  it('shows why a read again failed in place of the servers and the recommended connectors, until a read works, as the old section', async () => {
    const listMcpServers = vi
      .fn()
      .mockResolvedValueOnce(SERVERS)
      .mockRejectedValueOnce(new Error('OpenCode did not answer.'))
      .mockResolvedValue(SERVERS);
    const listRecommendedConnectors = vi
      .fn()
      .mockResolvedValueOnce(RECOMMENDED)
      .mockRejectedValueOnce(new Error('The recommended connectors are unknown.'))
      .mockResolvedValue(RECOMMENDED);
    const { app, section } = await drawRead({ listMcpServers, listRecommendedConnectors });

    await readConnectorsAgain(app.data.queryClient);
    const failed = describeSection(section());
    await readConnectorsAgain(app.data.queryClient);

    expect({ failed, read: describeSection(section()) }).toEqual({
      failed: describeOld(OLD_STATES.readFailed),
      read: describeOld(OLD_STATES.list),
    });
  });

  it('does not stop Escape in the form that adds a server, which has nothing to close', async () => {
    await drawRead();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    findField(findAddForm(), 'Name').dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(false);
  });

  it.each([0, 1])(
    'logs in to a server in the terminal under the servers, with its steps, and reads the servers again once the sign-in ends with code %i',
    async (exitCode) => {
      const listMcpServers = vi.fn().mockResolvedValue(SERVERS);
      const { devaim } = await drawRead({ listMcpServers });

      await userEvent.click(within(findCard('repo-tool')).getByRole('button', { name: 'Log in' }));
      await vi.waitUntil(() => devaim.startTerminal.mock.calls.length === 1);
      const terminal = screen.getByRole('region', { name: 'Terminal' });
      const steps = terminal.querySelector('p')?.textContent;
      devaim.emit('terminalExit', { sessionId: 'global:mcp-auth:repo-tool', launchId: 1, exitCode });

      await vi.waitFor(() => {
        expect(listMcpServers).toHaveBeenCalledTimes(2);
      });
      expect({ steps, starts: devaim.startTerminal.mock.calls.map(([{ projectId, kind }]) => ({ projectId, kind })) }).toEqual({
        steps: 'Log in to repo-tool.',
        starts: [{ projectId: null, kind: 'mcp-auth:repo-tool' }],
      });
    },
  );

  describe('reads that fail', () => {
    it.each([
      {
        name: 'the servers',
        calls: () => ({ listMcpServers: vi.fn().mockResolvedValueOnce(SERVERS).mockRejectedValue(new Error('OpenCode did not answer.')) }),
        error: 'OpenCode did not answer.',
      },
      {
        name: 'the recommended connectors',
        calls: () => ({ listRecommendedConnectors: vi.fn().mockResolvedValueOnce(RECOMMENDED).mockRejectedValue(new Error('Unknown.')) }),
        error: 'Unknown.',
      },
    ])('say again why $name could not be read when the next read fails the same way, as the old section', async ({ calls, error }) => {
      const { app } = await drawRead(calls());
      await readConnectorsAgain(app.data.queryClient);
      const first = screen.getByText(error);

      await readConnectorsAgain(app.data.queryClient);

      expect(screen.getByText(error)).not.toBe(first);
    });

    it('keep why the last reads failed in place of the lists, busy, while they are read again', async () => {
      const servers = answerWhenTold<[], McpServerSummary[]>();
      const recommended = answerWhenTold<[], RecommendedConnectorSummary[]>();
      const { app, section } = await drawRead({
        listMcpServers: vi
          .fn()
          .mockResolvedValueOnce(SERVERS)
          .mockRejectedValueOnce(new Error('OpenCode did not answer.'))
          .mockImplementation(servers.call),
        listRecommendedConnectors: vi
          .fn()
          .mockResolvedValueOnce(RECOMMENDED)
          .mockRejectedValueOnce(new Error('The recommended connectors are unknown.'))
          .mockImplementation(recommended.call),
      });
      await readConnectorsAgain(app.data.queryClient);

      const reading = readConnectorsAgain(app.data.queryClient);
      await vi.waitUntil(() => servers.answers.length === 1 && recommended.answers.length === 1);
      await vi.waitFor(() => {
        expect(findList().getAttribute('aria-busy')).toBe('true');
      });
      const whileReading = describeSection(section());
      servers.answers[0]?.resolve(SERVERS);
      recommended.answers[0]?.resolve(RECOMMENDED);
      await reading;

      expect(whileReading).toEqual(describeOld(OLD_STATES.readFailed, { isReadingServers: true, isReadingRecommended: true }));
    });

    it('keep the Edit form open, and what the user typed, when only the recommended connectors cannot be read', async () => {
      const listRecommendedConnectors = vi.fn().mockResolvedValueOnce(RECOMMENDED).mockRejectedValue(new Error('Unknown.'));
      const { app } = await drawRead({ listRecommendedConnectors });
      const form = await openEditForm('sentry');
      await userEvent.type(findField(form, 'Name'), '-prod');

      await readConnectorsAgain(app.data.queryClient);

      expect(findField(screen.getByRole('form', { name: 'Edit sentry' }), 'Name').value).toBe('sentry-prod');
    });

    it('keep the focus on the list when a read of the servers fails, as the old section', async () => {
      const listMcpServers = vi
        .fn()
        .mockResolvedValueOnce([SENTRY])
        .mockResolvedValueOnce([])
        .mockRejectedValue(new Error('OpenCode did not answer.'));
      const { app } = await drawRead({ listMcpServers, deleteMcpServer: vi.fn().mockResolvedValue(true) });
      await userEvent.click(findButton('Delete sentry'));
      expect(await waitForFocus(findList)).toBe(true);

      await readConnectorsAgain(app.data.queryClient);
      await readConnectorsAgain(app.data.queryClient);

      expect(document.activeElement).toBe(findList());
    });

    it('close the Edit form, as the user approved, and leave the focus where the user put it once a read works again', async () => {
      const listMcpServers = vi
        .fn()
        .mockResolvedValueOnce(SERVERS)
        .mockRejectedValueOnce(new Error('OpenCode did not answer.'))
        .mockResolvedValue(SERVERS);
      const { app, section } = await drawRead({ listMcpServers });
      await openEditForm('sentry');
      await readConnectorsAgain(app.data.queryClient);
      const name = findField(findAddForm(), 'Name');
      name.focus();

      await readConnectorsAgain(app.data.queryClient);

      expect({ markup: describeSection(section()), isNameFocused: document.activeElement === name }).toEqual({
        markup: describeOld(OLD_STATES.list),
        isNameFocused: true,
      });
    });

    it('say above the servers why a save failed when the read after it fails too, and do not bring the form back', async () => {
      const listMcpServers = vi
        .fn()
        .mockResolvedValueOnce(SERVERS)
        .mockRejectedValueOnce(new Error('OpenCode did not answer.'))
        .mockResolvedValue(SERVERS);
      const { app, section } = await drawRead({
        listMcpServers,
        updateMcpServer: vi.fn().mockRejectedValue(new Error('The disk is full.')),
      });
      const form = await openEditForm('sentry');

      await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
      await screen.findByText('The disk is full.');
      const failed = describeSection(section());
      await readConnectorsAgain(app.data.queryClient);

      expect({ failed, read: describeSection(section()) }).toEqual({
        failed: describeOld({ servers: { error: 'OpenCode did not answer.' }, listError: 'The disk is full.' }),
        read: describeOld({ listError: 'The disk is full.' }),
      });
    });
  });

  it('keeps what the user typed in the Edit form, and the focus, when a read removes a server above it', async () => {
    const first = generateMcpServer({ name: 'first' });
    const listMcpServers = vi
      .fn()
      .mockResolvedValueOnce([first, ...SERVERS])
      .mockResolvedValue(SERVERS);
    const { app } = await drawRead({ listMcpServers });
    const form = await openEditForm('sentry');
    await fill(form, { target: 'https://typed.example/mcp' });

    await readConnectorsAgain(app.data.queryClient);

    const shown = screen.getByRole('form', { name: 'Edit sentry' });
    expect({ typed: findField(shown, 'URL or command').value, isFocusInForm: shown.contains(document.activeElement) }).toEqual({
      typed: 'https://typed.example/mcp',
      isFocusInForm: true,
    });
  });

  it('keeps the Edit form open when an add is refused or fails', async () => {
    const addMcpServer = vi
      .fn()
      .mockResolvedValueOnce({ field: 'target', message: BARE_HOST })
      .mockRejectedValueOnce(new Error('The disk is full.'));
    await drawRead({ addMcpServer });
    await openEditForm('sentry');
    await fill(findAddForm(), { name: 'docs', target: 'docs.example/mcp' });

    await userEvent.click(findButton('Add the server'));
    await within(findAddForm()).findByRole('alert');
    const afterRefused = screen.queryByRole('form', { name: 'Edit sentry' }) !== null;
    await userEvent.click(findButton('Add the server'));
    await within(findAddForm()).findByText('The disk is full.');

    expect({ afterRefused, afterFailed: screen.queryByRole('form', { name: 'Edit sentry' }) !== null }).toEqual({
      afterRefused: true,
      afterFailed: true,
    });
  });

  it('keeps which server the last add added through an Edit, a save and a deletion, as the old section', async () => {
    await drawRead({
      addMcpServer: vi.fn().mockResolvedValue(null),
      updateMcpServer: vi.fn().mockResolvedValue(null),
      deleteMcpServer: vi.fn().mockResolvedValue(false),
    });
    await fill(findAddForm(), { name: 'docs', target: 'https://docs.example/mcp' });
    await userEvent.click(findButton('Add the server'));
    await screen.findByText('Added docs.');

    const form = await openEditForm('sentry');
    const afterEdit = screen.queryByText('Added docs.') !== null;
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await vi.waitUntil(() => screen.queryByRole('form', { name: 'Edit sentry' }) === null);
    const afterSave = screen.queryByText('Added docs.') !== null;
    await userEvent.click(findButton('Delete last'));
    await vi.waitUntil(() => !findButton('Delete last').disabled);

    expect({ afterEdit, afterSave, afterDeletion: screen.queryByText('Added docs.') !== null }).toEqual({
      afterEdit: true,
      afterSave: true,
      afterDeletion: true,
    });
  });

  it('says what a save did again when two saves end in the same words', async () => {
    const update = answerWhenTold<[string, McpServerDraft], McpServerDraftProblem | null>();
    await drawRead({ updateMcpServer: update.call });
    const first = await openEditForm('sentry');
    await userEvent.click(within(first).getByRole('button', { name: 'Save' }));
    await userEvent.click(within(first).getByRole('button', { name: 'Cancel' }));
    const second = await openEditForm('sentry');
    await userEvent.click(within(second).getByRole('button', { name: 'Save' }));
    await vi.waitUntil(() => update.answers.length === 2);
    update.answers[0]?.resolve(null);
    const said = (await screen.findByText(/^Saved sentry\./)).firstChild;

    update.answers[1]?.resolve(null);
    await vi.waitFor(() => {
      expect(screen.getByText(/^Saved sentry\./).firstChild).not.toBe(said);
    });
  });

  it('has no accessibility violation, loading, with the servers, with a field refused or a read failed', async () => {
    const loading = await drawConnectors({
      listMcpServers: () => new Promise(() => {}),
      listRecommendedConnectors: () => new Promise(() => {}),
    });
    const loadingViolations = await listAxeViolations(loading.host);
    loading.host.remove();
    const read = await drawRead({ updateMcpServer: vi.fn().mockResolvedValue({ field: 'target', message: BARE_HOST }) });
    const cards = await listAxeViolations(read.host);
    const form = await openEditForm('sentry');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await within(form).findByRole('alert');
    const refused = await listAxeViolations(read.host);
    read.host.remove();
    const failed = await drawRead({ listMcpServers: () => Promise.reject(new Error('OpenCode did not answer.')) });

    expect({ loadingViolations, cards, refused, failed: await listAxeViolations(failed.host) }).toEqual({
      loadingViolations: [],
      cards: [],
      refused: [],
      failed: [],
    });
  });
});

function render(message: Text): string {
  return createTextRenderer('en')(message);
}
