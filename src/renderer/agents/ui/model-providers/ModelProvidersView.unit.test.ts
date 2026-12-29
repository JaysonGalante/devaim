import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { nextTick } from 'vue';
import { writeSettings } from '#renderer/settings/index.ts';
import type {
  ClaudeSubscriptionSetup,
  InvokeApi,
  ModelProvider,
  ModelProviderList,
  Settings,
  SettingsChanges,
  VertexStatus,
} from '#shared/contract';
import { UserFacingError, describeError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type Text, type TranslationParams, isText, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateClaudeSubscription, generateModelProvider, generateVertexStatus } from '#test-support/generators/model-providers.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { readModelProvidersAgain } from '../../application/queries.ts';
import ModelProvidersView from './ModelProvidersView.vue';

const VERTEX_SIGNED_OUT = generateVertexStatus();
const VERTEX_CONNECTED = generateVertexStatus({ isSignedIn: true, projectId: 'acme-ai-platform', location: 'europe-west4' });
const VERTEX_NO_GCLOUD = generateVertexStatus({ isGcloudInstalled: false, projectId: 'acme-ai' });

const steps = (install: [boolean, boolean], signIn: [boolean, boolean], connect: [boolean, boolean]): ClaudeSubscriptionSetup['steps'] => [
  { kind: 'install', isDone: install[0], isActionOffered: install[1] },
  { kind: 'sign-in', isDone: signIn[0], isActionOffered: signIn[1] },
  { kind: 'connect', isDone: connect[0], isActionOffered: connect[1] },
];
const CLAUDE_INSTALL = generateClaudeSubscription({ plan: null, steps: steps([false, true], [false, false], [false, false]) });
const CLAUDE_SIGN_IN = generateClaudeSubscription({
  plan: null,
  steps: steps([true, false], [false, true], [false, false]),
});
const CLAUDE_CONNECT = generateClaudeSubscription();
const CLAUDE_PROBLEM = generateClaudeSubscription({ connectProblem: text('errors.claudeSubscription.modelsTimeout') });
const CLAUDE_CONNECTING = generateClaudeSubscription({ isConnecting: true });
const CLAUDE_CONNECTED = generateClaudeSubscription({
  state: 'connected',
  planOverridingVariable: 'ANTHROPIC_API_KEY',
  canDisconnect: true,
  steps: steps([true, false], [true, false], [true, false]),
});
const CLAUDE_SIGNED_OUT = generateClaudeSubscription({
  state: 'signed-out',
  plan: null,
  canDisconnect: true,
  steps: steps([true, false], [false, true], [true, false]),
});

const PROVIDERS: ModelProvider[] = [
  generateModelProvider({
    id: 'google-vertex',
    label: 'Vertex AI',
    company: 'Google Cloud',
    connectMethod: 'google-cloud',
    hint: 'domain.providers.googleVertex.hint',
  }),
  generateModelProvider({
    id: 'openai',
    label: 'ChatGPT',
    company: 'OpenAI',
    connectMethod: 'browser-sign-in',
    hint: 'domain.providers.openai.hint',
    connection: 'domain.providers.connection.signedIn',
    canLogOut: true,
  }),
  generateModelProvider({
    id: 'github-copilot',
    label: 'GitHub Copilot',
    company: 'GitHub',
    connectMethod: 'browser-sign-in',
    hint: 'domain.providers.githubCopilot.hint',
  }),
  generateModelProvider({
    id: 'openrouter',
    label: 'OpenRouter',
    company: 'OpenRouter',
    connectMethod: 'openrouter-sign-in',
    hint: 'domain.providers.openrouter.hint',
  }),
  generateModelProvider({
    id: 'claude-agent',
    label: 'Claude Code (via OpenCode)',
    company: 'OpenCode',
    connectMethod: 'claude-code',
    hint: 'domain.providers.claudeAgent.hint',
  }),
  generateModelProvider({
    id: 'anthropic',
    label: 'Claude API',
    company: 'Anthropic',
    connectMethod: 'api-key',
    hint: 'domain.providers.anthropic.hint',
    keyPageUrl: 'https://console.anthropic.com/settings/keys',
    connection: 'domain.providers.connection.apiKey',
    canLogOut: true,
  }),
  generateModelProvider({
    id: 'google',
    label: 'Gemini API',
    company: 'Google',
    connectMethod: 'api-key',
    keyPageUrl: 'https://aistudio.google.com/app/apikey',
    connection: 'domain.providers.connection.environmentVariable',
  }),
  generateModelProvider({ id: 'mistral', label: 'Mistral', company: 'Mistral AI', connectMethod: 'api-key' }),
  generateModelProvider({
    id: 'groq',
    label: 'Groq',
    company: '',
    connectMethod: 'browser-sign-in',
    connection: 'domain.providers.connection.signedIn',
    canLogOut: true,
  }),
];
const LIST: ModelProviderList = { providers: PROVIDERS, warning: null };
const LIST_OPENROUTER: ModelProviderList = {
  providers: PROVIDERS.map((each) =>
    each.id === 'openrouter' ? { ...each, connection: 'domain.providers.connection.apiKey', canLogOut: true } : each,
  ),
  warning: null,
};
const LIST_NO_CHATGPT: ModelProviderList = {
  providers: PROVIDERS.map((each) => (each.id === 'openai' ? { ...each, connection: null, canLogOut: false } : each)),
  warning: null,
};
const LIST_WARNING: ModelProviderList = {
  providers: PROVIDERS,
  warning: text('settings.providers.accountsWarning', { error: 'opencode: command not found' }),
};
const SETTINGS = generateSettings({
  disabledProviderIds: ['mistral'],
  areFreeModelsEnabled: false,
  vertexProjectId: '',
  vertexLocation: 'us-east5',
});

// What a card area shows: "Loading…" until its first read, why its first read failed, or what it read.
type ExpectedArea<Data> = 'loading' | { readonly error: unknown } | Data;

interface ExpectedState {
  readonly freeModels?: boolean;
  readonly freeModelsError?: unknown;
  readonly vertex?: ExpectedArea<VertexStatus>;
  readonly claude?: ExpectedArea<ClaudeSubscriptionSetup>;
  readonly providers?: ExpectedArea<ModelProviderList>;
  readonly turnedOff?: readonly string[];
  // The providers whose switch saves.
  readonly saving?: readonly string[];
  // Why the last read of a card failed, while the card stays.
  readonly readErrors?: { readonly vertex?: Error; readonly claude?: Error; readonly providers?: Error };
  // Why the last change of each provider failed, by its id.
  readonly errors?: Readonly<Record<string, unknown>>;
  // What the status line of the providers says.
  readonly status?: Text | null;
  readonly claudeStatus?: Text | null;
  // What the card of the Claude plan shows of its last change: a connection that runs, or why a change failed.
  readonly claudeChange?: { readonly isConnecting?: boolean; readonly error?: unknown };
  readonly isWaitingForOpenRouter?: boolean;
  readonly isSavingVertex?: boolean;
}

// The state of the section once each card is read.
const LOADED: ExpectedState = { vertex: VERTEX_SIGNED_OUT, claude: CLAUDE_INSTALL, providers: LIST };

// The markup of the section in each state of this file. Connect, the sign-in to OpenRouter and the Save of Vertex AI keep
// the focus while they run, unavailable rather than disabled.
function buildExpectedSection(
  language: Language,
  {
    freeModels = false,
    freeModelsError = null,
    vertex = 'loading',
    claude = 'loading',
    providers = 'loading',
    turnedOff = ['mistral'],
    saving = [],
    readErrors = {},
    errors = {},
    status = null,
    claudeStatus = null,
    claudeChange = {},
    isWaitingForOpenRouter = false,
    isSavingVertex = false,
  }: ExpectedState,
): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  const say = (error: unknown) => render(isText(error) ? error : describeError(error));
  const disabled = (isDisabled: boolean): Record<string, string> => (isDisabled ? { disabled: '' } : {});
  const isOn = (providerId: string) => !turnedOff.includes(providerId);
  const alert = (error?: unknown, id?: string) => {
    const hasError = error !== null && error !== undefined;
    return element(
      'p',
      { ...(id === undefined ? {} : { id }), class: 'form-error', role: 'alert', ...(hasError ? {} : { hidden: '' }) },
      hasError ? say(error) : null,
    );
  };
  const pill = (label: string, tone: string) => element('span', { class: `pill tone-${tone}` }, label);
  const off = (providerId: string) => (isOn(providerId) ? null : pill(t('settings.providers.off'), 'neutral'));
  // A button of the card of a provider, which its name tells too.
  const button = (
    label: MessageKey,
    name: MessageKey,
    provider: string,
    {
      variant,
      type = 'button',
      isDisabled = false,
      isRunning = false,
    }: { variant?: string; type?: string; isDisabled?: boolean; isRunning?: boolean } = {},
  ) =>
    element(
      'button',
      {
        class: variant ? `button button-${variant} button-small` : 'button button-small',
        type,
        'aria-label': t(name, { provider }),
        ...(isRunning ? { 'aria-disabled': 'true' } : disabled(isDisabled)),
      },
      t(label),
    );
  const providerSwitch = (providerId: string, label: string) =>
    element('input', {
      class: 'switch',
      type: 'checkbox',
      role: 'switch',
      'aria-label': t('settings.providers.useProvider', { provider: label }),
      ...disabled(saving.includes(providerId)),
    });
  const step = (isDone: boolean, title: string, doneKey: MessageKey, ...actions: Array<HTMLElement | null>) =>
    element(
      'li',
      { class: isDone ? 'setup-step is-done' : 'setup-step' },
      element(
        'span',
        { class: 'setup-step-title' },
        title,
        isDone ? element('span', { class: 'visually-hidden' }, ' (', t(doneKey), ')') : null,
      ),
      ...actions,
    );
  // Why the last read failed shows above the cards, which stay once read.
  const area = <Data>(
    shown: ExpectedArea<Data>,
    readError: Error | undefined,
    draw: (data: Data) => HTMLElement[],
    attributes: Record<string, string> = {},
  ) => {
    if (shown === 'loading') {
      const loading = element('p', { class: 'muted' }, t('shared.blocks.loading'));
      return [alert(readError), element('div', { ...attributes, 'aria-busy': 'true' }, loading)];
    }
    if (typeof shown === 'object' && shown !== null && 'error' in shown) return [alert(shown.error)];
    return [alert(readError), element('div', attributes, ...draw(shown))];
  };
  const terminal = () =>
    element(
      'div',
      { class: 'inline-terminal-block', role: 'region', 'aria-label': t('shared.terminal.inlineLabel'), hidden: '' },
      element('p', { class: 'field-hint', hidden: '' }),
      element('div', { class: 'inline-terminal' }),
    );
  const field = (id: string, label: string, attributes: Record<string, string>) =>
    element(
      'div',
      { class: 'field' },
      element('label', { class: 'field-label', for: id }, label),
      element('input', {
        id,
        class: 'input mono',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-describedby': 'vertex-role',
        ...attributes,
      }),
      alert(undefined, `${id}-error`),
    );
  const vertexCard = (status: VertexStatus) => {
    const on = isOn('google-vertex');
    const isConnected = status.isSignedIn && status.projectId !== '';
    return element(
      'article',
      { class: 'card', 'aria-labelledby': 'vertex-title' },
      element(
        'div',
        { class: 'card-header' },
        element('h3', { id: 'vertex-title', class: 'card-title' }, 'Vertex AI'),
        isConnected ? pill(t('common.connected'), 'success') : on ? pill(t('settings.providers.recommended'), 'accent') : null,
        off('google-vertex'),
        providerSwitch('google-vertex', 'Vertex AI'),
      ),
      element('p', { class: 'field-hint' }, t('settings.providers.vertexDescription')),
      element(
        'ol',
        { class: 'setup-steps' },
        step(
          status.isGcloudInstalled,
          t('settings.providers.installGoogleCloudCli'),
          'settings.providers.done',
          status.isGcloudInstalled
            ? null
            : button('settings.providers.install', 'settings.providers.installLabel', 'Vertex AI', { isDisabled: !on }),
        ),
        step(
          status.isSignedIn,
          t('settings.providers.googleSignInTitle'),
          'settings.providers.done',
          status.isGcloudInstalled
            ? status.isSignedIn
              ? button('settings.providers.signInAgain', 'settings.providers.signInAgainLabel', 'Vertex AI', { isDisabled: !on })
              : button('settings.providers.signInWithGoogle', 'settings.providers.signInWithGoogleLabel', 'Vertex AI', { isDisabled: !on })
            : null,
        ),
        step(
          status.projectId !== '',
          t('settings.providers.chooseProject'),
          'settings.providers.done',
          element(
            'form',
            { class: 'vertex-form', 'aria-label': t('settings.providers.chooseProject') },
            field('vertex-project', t('settings.providers.projectId'), { placeholder: 'my-company-ai', ...disabled(!on) }),
            field('vertex-location', t('settings.providers.region'), disabled(!on)),
            button('common.save', 'settings.providers.saveProjectLabel', 'Vertex AI', {
              type: 'submit',
              isDisabled: !on,
              isRunning: isSavingVertex,
            }),
          ),
        ),
      ),
      element('p', { id: 'vertex-role', class: 'field-hint' }, t('settings.providers.vertexRoleHint')),
    );
  };
  const claudeCard = (setup: ClaudeSubscriptionSetup) => {
    const on = isOn('claude-agent');
    const label = t('domain.providers.claudeAgent.label');
    const signIn = () =>
      button('settings.claudeSubscription.signIn', 'settings.claudeSubscription.signInLabel', label, { isDisabled: !on });
    const { isConnecting = false, error = setup.connectProblem } = claudeChange;
    const stepTitle = { install: 'installStep', 'sign-in': 'signInStep', connect: 'connectStep' } as const;
    const stepActions = (
      kind: ClaudeSubscriptionSetup['steps'][number]['kind'],
      isDone: boolean,
      isOffered: boolean,
    ): Array<HTMLElement | null> => {
      if (kind === 'sign-in' && isDone && setup.plan)
        return [
          element(
            'span',
            { class: 'muted' },
            t('settings.claudeSubscription.plan', { plan: setup.plan.charAt(0).toUpperCase() + setup.plan.slice(1) }),
          ),
        ];
      if (!isOffered) return [];
      if (kind === 'install')
        return [button('settings.claudeSubscription.install', 'settings.claudeSubscription.installLabel', label, { isDisabled: !on })];
      if (kind === 'sign-in') return [signIn()];
      return [
        isConnecting
          ? button('settings.claudeSubscription.connecting', 'settings.claudeSubscription.connectingLabel', label, { isRunning: true })
          : button('settings.claudeSubscription.connect', 'settings.claudeSubscription.connectLabel', label, { isDisabled: !on }),
      ];
    };
    return element(
      'article',
      { class: 'card', 'aria-labelledby': 'claude-title' },
      element(
        'div',
        { class: 'card-header' },
        element('h3', { id: 'claude-title', class: 'card-title', tabindex: '-1' }, label),
        element('span', { class: 'muted' }, 'OpenCode'),
        setup.state === 'connected'
          ? pill(t('common.connected'), 'success')
          : setup.state === 'signed-out'
            ? pill(t('settings.claudeSubscription.signedOut'), 'warning')
            : pill(t('common.notConnected'), 'neutral'),
        off('claude-agent'),
        providerSwitch('claude-agent', label),
      ),
      element('p', { class: 'field-hint' }, t('settings.claudeSubscription.description')),
      setup.planOverridingVariable
        ? element(
            'p',
            { class: 'banner banner-inline' },
            t('settings.claudeSubscription.apiKeyOverride', { variable: setup.planOverridingVariable }),
          )
        : null,
      element(
        'ol',
        { class: 'setup-steps' },
        ...setup.steps.map(({ kind, isDone, isActionOffered }) =>
          step(
            isDone,
            t(`settings.claudeSubscription.${stepTitle[kind]}`),
            'settings.claudeSubscription.done',
            ...stepActions(kind, isDone, isActionOffered),
          ),
        ),
      ),
      isConnecting
        ? element('p', { class: 'field-hint' }, t('settings.claudeSubscription.connectingHint'))
        : element('p', { class: 'field-hint', hidden: '' }),
      alert(isConnecting ? null : error),
      element(
        'p',
        { class: 'field-hint' },
        t('settings.claudeSubscription.tokenHint'),
        ' ',
        element('button', { class: 'link-button', type: 'button' }, t('settings.claudeSubscription.logOutInAccounts')),
      ),
      setup.canDisconnect && !setup.isConnecting
        ? element(
            'div',
            { class: 'card-actions' },
            button('settings.claudeSubscription.disconnect', 'settings.claudeSubscription.disconnectLabel', label, { variant: 'quiet' }),
          )
        : null,
    );
  };
  const providerCard = (provider: ModelProvider) => {
    const on = isOn(provider.id);
    const { label } = provider;
    const signInAgain = () => button('settings.providers.signInAgain', 'settings.providers.signInAgainLabel', label, { isDisabled: !on });
    const connectButtons = (): Array<HTMLElement | null> => {
      if (provider.connectMethod === 'browser-sign-in') {
        if (provider.connection) return [signInAgain()];
        return [button('settings.providers.signIn', 'settings.providers.signInLabel', label, { isDisabled: !on })];
      }
      if (provider.connectMethod === 'openrouter-sign-in') {
        if (isWaitingForOpenRouter)
          return [button('settings.providers.waitingForBrowser', 'settings.providers.waitingForBrowserLabel', label, { isRunning: true })];
        if (provider.connection) return [signInAgain()];
        // Its label names the provider already.
        return [button('settings.providers.signInWithOpenRouter', 'settings.providers.signInWithOpenRouter', label, { isDisabled: !on })];
      }
      if (provider.connectMethod === 'api-key')
        return [
          button('settings.providers.enterKey', 'settings.providers.enterKeyLabel', label, { isDisabled: !on }),
          provider.keyPageUrl
            ? button('settings.providers.getKey', 'settings.providers.getKeyLabel', label, { variant: 'quiet', isDisabled: !on })
            : null,
          button('settings.providers.pasteKey', 'settings.providers.pasteKeyLabel', label, { variant: 'quiet', isDisabled: !on }),
        ];
      return [];
    };
    return element(
      'article',
      { class: 'card provider-card', 'aria-labelledby': `${provider.id}-title` },
      element(
        'div',
        { class: 'card-header' },
        element('h3', { id: `${provider.id}-title`, class: 'card-title', tabindex: '-1' }, label),
        provider.company && provider.company !== label ? element('span', { class: 'muted provider-company' }, provider.company) : null,
        providerSwitch(provider.id, label),
      ),
      element(
        'div',
        { class: 'label-row' },
        provider.connection ? pill(t(provider.connection), 'success') : pill(t('common.notConnected'), 'neutral'),
        off(provider.id),
      ),
      provider.hint ? element('p', { class: 'field-hint' }, t(provider.hint)) : null,
      element(
        'div',
        { class: 'card-actions' },
        ...connectButtons(),
        provider.canLogOut
          ? button('settings.providers.disconnect', 'settings.providers.disconnectLabel', label, { variant: 'quiet' })
          : null,
      ),
      alert(errors[provider.id]),
    );
  };
  const shownWarning = typeof providers === 'object' && 'providers' in providers ? providers.warning : null;
  return element(
    'div',
    { class: 'settings-section' },
    element('h2', { class: 'settings-section-title' }, t('settings.providers.title')),
    element('p', { class: 'muted' }, t('settings.providers.description')),
    element(
      'div',
      { class: freeModels ? 'card switch-row banner-inline' : 'card switch-row' },
      element(
        'label',
        { for: 'free-models', class: 'connector-text' },
        element('span', { class: 'connector-name' }, t('settings.providers.freeModels')),
        element('span', { id: 'free-models-hint', class: 'muted', 'aria-hidden': 'true' }, t('settings.providers.freeModelsHint')),
      ),
      element('input', {
        id: 'free-models',
        class: 'switch',
        type: 'checkbox',
        role: 'switch',
        'aria-describedby': 'free-models-hint',
      }),
    ),
    alert(freeModelsError),
    ...area(vertex, readErrors.vertex, (setup) => [vertexCard(setup)]),
    alert(errors['google-vertex']),
    terminal(),
    ...area(claude, readErrors.claude, (setup) => [claudeCard(setup)]),
    alert(errors['claude-agent']),
    element('p', { class: 'visually-hidden', role: 'status' }, claudeStatus === null ? '' : render(claudeStatus)),
    terminal(),
    element('h3', { class: 'settings-subtitle', tabindex: '-1' }, t('settings.providers.otherProviders')),
    element(
      'div',
      { class: 'banner-region', role: 'status' },
      shownWarning === null ? null : element('div', { class: 'banner banner-inline' }, element('span', {}, render(shownWarning))),
    ),
    ...area(
      providers,
      readErrors.providers,
      (list) =>
        list.providers.filter(({ connectMethod }) => connectMethod !== 'google-cloud' && connectMethod !== 'claude-code').map(providerCard),
      { class: 'provider-grid' },
    ),
    element('p', { class: 'visually-hidden', role: 'status' }, status === null ? '' : render(status)),
  );
}

function element(tag: string, attributes: Record<string, string> = {}, ...children: Array<Node | string | null>): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.append(...children.filter((child): child is Node | string => child !== null && child !== ''));
  return created;
}

// Vue generates the ids: the tests by name check that each names what it should. Vue writes the classes a component is
// given after or before its own: the order changes nothing. A text split in two nodes reads as one.
function describeSection(section: Element): Markup | null {
  const merged = section.cloneNode(true);
  merged.normalize();
  return describeMarkup(merged, (name, value) => {
    if (name === 'id' || name === 'for' || name === 'aria-labelledby' || name === 'aria-describedby') return '(id)';
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

function describeExpected(state: ExpectedState, language: Language = 'en') {
  return describeSection(buildExpectedSection(language, state));
}

beforeEach(() => {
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
  document.head.replaceChildren();
});

interface Drawn {
  readonly app: ScreenApp;
  readonly devaim: FakeDevaim;
  readonly section: () => HTMLElement;
  readonly onOpenAccounts: ReturnType<typeof vi.fn>;
}

async function drawProviders(
  calls: Partial<InvokeApi> = {},
  { settings = SETTINGS, language = 'en', isRead = true }: { settings?: Settings; language?: Language; isRead?: boolean } = {},
): Promise<Drawn> {
  const devaim = createFakeDevaim({
    fetchVertexStatus: () => Promise.resolve(VERTEX_SIGNED_OUT),
    fetchClaudeSubscription: () => Promise.resolve(CLAUDE_INSTALL),
    listModelProviders: () => Promise.resolve(LIST),
    listModels: () => new Promise(() => undefined),
    startTerminal: (request) => Promise.resolve({ sessionId: `global:${request.kind}`, launchId: 1, replay: '' }),
    stopTerminal: () => Promise.resolve(),
    writeTerminal: () => undefined,
    resizeTerminal: () => undefined,
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, settings);
  const onOpenAccounts = vi.fn();
  const { host } = await app.mountScreen(ModelProvidersView, { onOpenAccounts });
  const section = () => host.firstElementChild as HTMLElement;
  if (isRead) {
    await vi.waitFor(() => {
      expect(section().querySelectorAll('[aria-busy]')).toHaveLength(0);
    });
  }
  return { app, devaim, section, onOpenAccounts };
}

function findCard(name: string): HTMLElement {
  return screen.getByRole('article', { name });
}

// A button of the card of a provider, by what it shows: its name holds the provider too.
function findProviderButton(provider: string, label: string | RegExp): HTMLButtonElement {
  return within(findCard(provider)).getByText<HTMLButtonElement>(label, { selector: 'button' });
}

function describedText(control: HTMLElement): string {
  const ids = control.getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent).join(' ');
}

function findSwitch(name: string): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('switch', { name });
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

describe('ModelProvidersView', () => {
  it.each<Language>(['en', 'fr'])('draws "Loading…" in each card until its first read, then its markup, in %s', async (language) => {
    const vertex = answerWhenTold<[], VertexStatus>();
    const claude = answerWhenTold<[], ClaudeSubscriptionSetup>();
    const providers = answerWhenTold<[], ModelProviderList>();
    const { section } = await drawProviders(
      { fetchVertexStatus: vertex.call, fetchClaudeSubscription: claude.call, listModelProviders: providers.call },
      { language, isRead: false },
    );
    await vi.waitFor(() => {
      expect(providers.answers).toHaveLength(1);
    });
    const reading = describeSection(section());

    vertex.answers[0]?.resolve(VERTEX_SIGNED_OUT);
    claude.answers[0]?.resolve(CLAUDE_INSTALL);
    providers.answers[0]?.resolve(LIST);
    await vi.waitFor(() => {
      expect(section().querySelectorAll('[aria-busy]')).toHaveLength(0);
    });

    expect({ reading, read: describeSection(section()) }).toEqual({
      reading: describeExpected({}, language),
      read: describeExpected({ vertex: VERTEX_SIGNED_OUT, claude: CLAUDE_INSTALL, providers: LIST }, language),
    });
  });

  it.each<{ label: string; calls: Partial<InvokeApi>; turnedOff?: readonly string[]; state: ExpectedState }>([
    {
      label: 'with Vertex AI connected, Claude Code waiting for sign-in, and no Mistral key',
      calls: { fetchVertexStatus: () => Promise.resolve(VERTEX_CONNECTED), fetchClaudeSubscription: () => Promise.resolve(CLAUDE_SIGN_IN) },
      state: { vertex: VERTEX_CONNECTED, claude: CLAUDE_SIGN_IN, providers: LIST },
    },
    {
      label: 'with Claude Code signed in without a plan, offering Connect with no plan note',
      calls: { fetchClaudeSubscription: () => Promise.resolve({ ...CLAUDE_CONNECT, plan: null }) },
      state: { vertex: VERTEX_SIGNED_OUT, claude: { ...CLAUDE_CONNECT, plan: null }, providers: LIST },
    },
    {
      label: 'without the Google Cloud CLI, with Claude Code signed out, and the warning of OpenCode, as the user approved',
      calls: {
        fetchVertexStatus: () => Promise.resolve(VERTEX_NO_GCLOUD),
        fetchClaudeSubscription: () => Promise.resolve(CLAUDE_SIGNED_OUT),
        listModelProviders: () => Promise.resolve(LIST_WARNING),
      },
      state: { vertex: VERTEX_NO_GCLOUD, claude: CLAUDE_SIGNED_OUT, providers: LIST_WARNING },
    },
    {
      label: 'with the providers turned off, and the problem of the Claude plan',
      calls: { fetchClaudeSubscription: () => Promise.resolve(CLAUDE_PROBLEM) },
      turnedOff: ['google-vertex', 'claude-agent', 'openai', 'anthropic', 'openrouter'],
      state: {
        claude: CLAUDE_PROBLEM,
        vertex: VERTEX_SIGNED_OUT,
        providers: LIST,
        turnedOff: ['google-vertex', 'claude-agent', 'openai', 'anthropic', 'openrouter'],
      },
    },
    {
      label: 'with the Claude plan connected, billed to a key instead, and OpenRouter signed in',
      calls: {
        fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTED),
        listModelProviders: () => Promise.resolve(LIST_OPENROUTER),
      },
      state: { claude: CLAUDE_CONNECTED, vertex: VERTEX_SIGNED_OUT, providers: LIST_OPENROUTER },
    },
    {
      label: 'with Vertex AI and the Claude plan off, while they offer to install the Google Cloud CLI and to sign in',
      calls: {
        fetchVertexStatus: () => Promise.resolve(VERTEX_NO_GCLOUD),
        fetchClaudeSubscription: () => Promise.resolve(CLAUDE_SIGNED_OUT),
      },
      turnedOff: ['google-vertex', 'claude-agent'],
      state: { vertex: VERTEX_NO_GCLOUD, claude: CLAUDE_SIGNED_OUT, providers: LIST, turnedOff: ['google-vertex', 'claude-agent'] },
    },
    {
      label: 'while the main process connects the agents again, which hides Disconnect',
      calls: { fetchClaudeSubscription: () => Promise.resolve({ ...CLAUDE_CONNECTED, isConnecting: true }) },
      state: { vertex: VERTEX_SIGNED_OUT, claude: { ...CLAUDE_CONNECTED, isConnecting: true }, providers: LIST },
    },
    {
      label: 'when no read worked',
      calls: {
        fetchVertexStatus: () => Promise.reject(new Error('gcloud crashed')),
        fetchClaudeSubscription: () => Promise.reject(new Error('claude crashed')),
        listModelProviders: () => Promise.reject(new Error('opencode crashed')),
      },
      state: {
        vertex: { error: new Error('gcloud crashed') },
        claude: { error: new Error('claude crashed') },
        providers: { error: new Error('opencode crashed') },
      },
    },
  ])('draws its markup $label', async ({ calls, turnedOff, state }) => {
    const { section } = await drawProviders(calls, {
      settings: turnedOff === undefined ? SETTINGS : { ...SETTINGS, disabledProviderIds: [...turnedOff] },
    });

    expect(describeSection(section())).toEqual(describeExpected(state));
  });
});

describe('ModelProvidersView: the names', () => {
  it.each<Language>(['en', 'fr'])('gives each button a name of its own, which starts with what it shows, in %s', async (language) => {
    const { section } = await drawProviders({ fetchClaudeSubscription: () => Promise.resolve(CLAUDE_SIGN_IN) }, { language });

    const names = within(section())
      .getAllByRole('button')
      .map((button) => ({ label: button.textContent, name: button.getAttribute('aria-label') ?? button.textContent }));

    // A user who speaks what a button shows reaches it (WCAG 2.5.3).
    expect({
      shared: names.filter(({ name }, index) => names.findIndex((other) => other.name === name) !== index),
      withoutLabel: names.filter(({ label, name }) => !name.startsWith(label)),
    }).toEqual({ shared: [], withoutLabel: [] });
  });

  it.each<Language>(['en', 'fr'])('keeps in each name what the button shows while its change runs, in %s', async (language) => {
    const { section } = await drawProviders(
      {
        fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTING),
        connectClaudeSubscription: () => new Promise(() => undefined),
        signInToOpenRouter: () => new Promise(() => undefined),
      },
      { language },
    );
    await userEvent.click(findProviderButton('OpenRouter', /OpenRouter$/));

    const busy = [...section().querySelectorAll('button[aria-disabled="true"]')];

    expect(busy.map((button) => button.getAttribute('aria-label')?.startsWith(`${button.textContent} `))).toEqual([true, true]);
  });

  it('describes the fields of Vertex AI by the role that the account needs, in a form with a name', async () => {
    await drawProviders();

    const form = within(screen.getByRole('form', { name: 'Choose the Google Cloud project' }));

    const role = 'Your account needs the Vertex AI User role on the project, and the models must be turned on in Model Garden.';
    expect(form.getAllByRole('textbox').map((field) => describedText(field))).toEqual([role, role]);
  });
});

describe('ModelProvidersView: the switches', () => {
  it('saves the free models at once, in the warning look', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { app, section } = await drawProviders({ updateSettings: call });

    await userEvent.click(findSwitch('OpenCode free models'));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileSaved = { markup: describeSection(section()) };
    answers[0]?.resolve({ ...SETTINGS, areFreeModelsEnabled: true });

    await vi.waitFor(() => {
      expect(app.data.queryClient.isMutating()).toBe(0);
    });
    expect({
      whileSaved,
      markup: describeSection(section()),
      sent: call.mock.calls,
      isOn: findSwitch('OpenCode free models').checked,
    }).toEqual({
      whileSaved: { markup: describeExpected({ ...LOADED, freeModels: true }) },
      markup: describeExpected({ ...LOADED, freeModels: true }),
      sent: [[{ areFreeModelsEnabled: true }]],
      isOn: true,
    });
  });

  it('turns the free models back and says why each time they are not saved, with the focus kept on the switch', async () => {
    const failure = new Error('EACCES: permission denied');
    const { section } = await drawProviders({ updateSettings: () => Promise.reject(failure) });
    const freeModels = findSwitch('OpenCode free models');

    await userEvent.click(freeModels);
    const reason = await screen.findByRole('alert');
    const first = { markup: describeSection(section()), isOn: freeModels.checked, isFocused: document.activeElement === freeModels };
    await userEvent.click(freeModels);
    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).not.toBe(reason);
    });

    expect({ first, isOn: freeModels.checked }).toEqual({
      first: { markup: describeExpected({ ...LOADED, freeModelsError: failure }), isOn: false, isFocused: true },
      isOn: false,
    });
  });

  it.each([
    { card: 'of Vertex AI', name: 'Use Vertex AI', providerId: 'google-vertex' },
    { card: 'of Claude Code (via OpenCode)', name: 'Use Claude Code (via OpenCode)', providerId: 'claude-agent' },
    { card: 'of a provider', name: 'Use Claude API', providerId: 'anthropic' },
  ])(
    'saves the switch $card, unavailable with its card as before while saved, then gives it the focus back and tells the models changed',
    async ({ name, providerId }) => {
      const { call, answers } = answerWhenTold<[string, boolean], Settings>();
      const { section } = await drawProviders({ setProviderEnabled: call });
      const toggle = () => findSwitch(name);

      await userEvent.click(toggle());
      await vi.waitFor(() => {
        expect(answers).toHaveLength(1);
      });
      const whileSaved = describeSection(section());
      moveFocusToPage();
      answers[0]?.resolve({ ...SETTINGS, disabledProviderIds: ['mistral', providerId] });

      expect({
        whileSaved,
        isFocused: await waitForFocus(toggle),
        markup: describeSection(section()),
        sent: call.mock.calls,
      }).toEqual({
        whileSaved: describeExpected({ ...LOADED, saving: [providerId] }),
        isFocused: true,
        markup: describeExpected({ ...LOADED, turnedOff: ['mistral', providerId] }),
        sent: [[providerId, false]],
      });
    },
  );

  it.each([
    { label: 'under the card of Vertex AI', name: 'Use Vertex AI' },
    { label: 'under the card of Claude Code (via OpenCode)', name: 'Use Claude Code (via OpenCode)' },
    { label: 'in the card of a provider', name: 'Use ChatGPT' },
  ])('says again $label why a switch was not saved, when it fails again: the reason goes while it saves', async ({ name }) => {
    const { call, answers } = answerWhenTold<[string, boolean], Settings>();
    await drawProviders({ setProviderEnabled: call, fetchSettings: () => Promise.resolve(SETTINGS) });
    const alertsWhileSaved: number[] = [];
    const alerts = new Set<HTMLElement>();

    for (const attempt of [0, 1]) {
      await userEvent.click(findSwitch(name));
      await vi.waitFor(() => {
        expect(answers).toHaveLength(attempt + 1);
      });
      alertsWhileSaved.push(screen.queryAllByRole('alert').length);
      answers[attempt]?.reject(new UserFacingError('errors.settings.keychainUnavailable'));
      alerts.add(await screen.findByRole('alert'));
      await vi.waitFor(() => {
        expect(findSwitch(name).disabled).toBe(false);
      });
    }

    // An alert drawn afresh is said again, even in the same words.
    expect({ alertsWhileSaved, alerts: alerts.size }).toEqual({ alertsWhileSaved: [0, 0], alerts: 2 });
  });

  it.each([
    { label: 'under the card of Vertex AI', name: 'Use Vertex AI', providerId: 'google-vertex' },
    { label: 'under the card of Claude Code (via OpenCode)', name: 'Use Claude Code (via OpenCode)', providerId: 'claude-agent' },
    { label: 'in the card of another provider', name: 'Use ChatGPT', providerId: 'openai' },
  ])(
    'says why the switch of a provider was not saved $label, in view, turns it back and gives it the focus back',
    async ({ name, providerId }) => {
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
      const failure = new UserFacingError('errors.settings.keychainUnavailable');
      const { call, answers } = answerWhenTold<[string, boolean], Settings>();
      const { section } = await drawProviders({ setProviderEnabled: call, fetchSettings: () => Promise.resolve(SETTINGS) });

      await userEvent.click(findSwitch(name));
      await vi.waitFor(() => {
        expect(answers).toHaveLength(1);
      });
      moveFocusToPage();
      answers[0]?.reject(failure);

      expect({
        isFocused: await waitForFocus(() => findSwitch(name)),
        isOn: findSwitch(name).checked,
        markup: describeSection(section()),
        scrolledTo: scrollIntoView.mock.contexts,
      }).toEqual({
        isFocused: true,
        isOn: true,
        markup: describeExpected({ ...LOADED, errors: { [providerId]: failure } }),
        scrolledTo: [screen.getByRole('alert')],
      });
    },
  );
});

describe('ModelProvidersView: the other providers', () => {
  it('says in the card of a provider why its key could not be pasted, reads the providers again, and keeps the focus on the button, as the user approved', async () => {
    const failure = new UserFacingError('errors.providers.noKeyInClipboard');
    const listModelProviders = vi.fn().mockResolvedValueOnce(LIST).mockResolvedValue(LIST_NO_CHATGPT);
    const { section } = await drawProviders({
      listModelProviders,
      saveProviderKeyFromClipboard: () => Promise.reject(failure),
    });
    const paste = () => findProviderButton('Claude API', 'Paste key from clipboard');

    await userEvent.click(paste());
    await screen.findByText('The clipboard does not hold an API key. Copy the key, then try again.');

    expect({
      markup: describeSection(section()),
      isFocused: document.activeElement === paste(),
    }).toEqual({
      markup: describeExpected({ ...LOADED, providers: LIST_NO_CHATGPT, errors: { anthropic: failure } }),
      isFocused: true,
    });
  });

  it('signs in to OpenRouter, keeping the focus on its button, which says it waits for the browser, as the user approved', async () => {
    const { call, answers } = answerWhenTold<[], ModelProviderList>();
    const { section } = await drawProviders({ signInToOpenRouter: call });
    // Its first button, before Disconnect once signed in.
    const button = () => findProviderButton('OpenRouter', /^(Sign in|Waiting)/);

    await userEvent.click(button());
    await userEvent.click(button());
    const whileSigningIn = {
      markup: describeSection(section()),
      isFocused: document.activeElement === button(),
      calls: call.mock.calls.length,
    };
    answers[0]?.resolve(LIST_OPENROUTER);

    await vi.waitFor(() => {
      expect(button().getAttribute('aria-disabled')).toBeNull();
    });
    expect({
      whileSigningIn,
      markup: describeSection(section()),
      isFocused: document.activeElement === button(),
      label: button().textContent,
    }).toEqual({
      whileSigningIn: { markup: describeExpected({ ...LOADED, isWaitingForOpenRouter: true }), isFocused: true, calls: 1 },
      markup: describeExpected({
        ...LOADED,
        providers: LIST_OPENROUTER,
        status: text('settings.providers.connectedStatus', { provider: 'OpenRouter' }),
      }),
      isFocused: true,
      label: 'Sign in again',
    });
  });

  it.each([
    { provider: 'Claude API', label: 'Paste key from clipboard', method: 'saveProviderKeyFromClipboard', said: 'Claude API is connected.' },
    { provider: 'ChatGPT', label: 'Disconnect', method: 'logOutOfProvider', said: 'ChatGPT is disconnected.' },
  ] as const)(
    '$label keeps the focus while it runs, and ignores a second press, then the status line says it worked',
    async ({ provider, label, method, said }) => {
      const { call, answers } = answerWhenTold<[string], ModelProviderList>();
      await drawProviders({ [method]: call });
      const button = () => findProviderButton(provider, label);
      const isBusy = (each: HTMLElement) => each.getAttribute('aria-disabled') === 'true';

      await userEvent.click(button());
      await userEvent.click(button());
      const whileRunning = {
        calls: call.mock.calls.length,
        isFocused: document.activeElement === button(),
        busy: screen.getAllByRole('button').filter(isBusy),
        said: screen.queryByText(said),
      };
      const pressed = button();
      answers[0]?.resolve(LIST_NO_CHATGPT);
      await screen.findByText(said);
      await nextTick();

      expect({ whileRunning, busy: screen.getAllByRole('button').filter(isBusy), role: screen.getByText(said).role }).toEqual({
        whileRunning: { calls: 1, isFocused: true, busy: [pressed], said: null },
        busy: [],
        role: 'status',
      });
    },
  );

  it('disconnects a provider, whose card then shows it signed out, and whose title takes the focus from Disconnect', async () => {
    const { section, devaim } = await drawProviders({ logOutOfProvider: () => Promise.resolve(LIST_NO_CHATGPT) });

    await userEvent.click(findProviderButton('ChatGPT', 'Disconnect'));

    expect({
      isTitleFocused: await waitForFocus(() => screen.getByRole('heading', { level: 3, name: 'ChatGPT' })),
      markup: describeSection(section()),
      calls: devaim.logOutOfProvider.mock.calls,
    }).toEqual({
      isTitleFocused: true,
      markup: describeExpected({
        ...LOADED,
        providers: LIST_NO_CHATGPT,
        status: text('settings.providers.disconnectedStatus', { provider: 'ChatGPT' }),
      }),
      calls: [['openai']],
    });
  });

  it('gives the focus to the title Other providers once a provider that only OpenCode knows is disconnected, with its card', async () => {
    const withoutGroq = { ...LIST, providers: PROVIDERS.filter(({ id }) => id !== 'groq') };
    await drawProviders({ logOutOfProvider: () => Promise.resolve(withoutGroq) });

    await userEvent.click(findProviderButton('Groq', 'Disconnect'));

    expect({
      isTitleFocused: await waitForFocus(() => screen.getByRole('heading', { level: 3, name: 'Other providers' })),
      cards: screen.queryAllByRole('article', { name: 'Groq' }).length,
    }).toEqual({ isTitleFocused: true, cards: 0 });
  });

  it('gives the focus to the title of a card when a read, such as after a sign-out made elsewhere, takes Disconnect away', async () => {
    const { app } = await drawProviders({
      listModelProviders: vi.fn().mockResolvedValueOnce(LIST).mockResolvedValue(LIST_NO_CHATGPT),
    });
    findProviderButton('ChatGPT', 'Disconnect').focus();

    await readModelProvidersAgain(app.data.queryClient);

    expect(await waitForFocus(() => screen.getByRole('heading', { level: 3, name: 'ChatGPT' }))).toBe(true);
  });

  it('gives the focus to the title Other providers when a card goes while its switch has the focus', async () => {
    const withoutGroq = { ...LIST, providers: PROVIDERS.filter(({ id }) => id !== 'groq') };
    const { app } = await drawProviders({ listModelProviders: vi.fn().mockResolvedValueOnce(LIST).mockResolvedValue(withoutGroq) });
    findSwitch('Use Groq').focus();

    await readModelProvidersAgain(app.data.queryClient);

    expect(await waitForFocus(() => screen.getByRole('heading', { level: 3, name: 'Other providers' }))).toBe(true);
  });

  it('leaves the focus in the field where the user types when a read takes a card away', async () => {
    const withoutGroq = { ...LIST, providers: PROVIDERS.filter(({ id }) => id !== 'groq') };
    const { app } = await drawProviders({ listModelProviders: vi.fn().mockResolvedValueOnce(LIST).mockResolvedValue(withoutGroq) });
    const field = findVertexField('Project ID');
    field.focus();

    await readModelProvidersAgain(app.data.queryClient);
    await vi.waitFor(() => {
      expect(screen.queryByRole('article', { name: 'Groq' })).toBeNull();
    });

    expect(document.activeElement).toBe(field);
  });

  it('leaves the focus where the user went while a provider is disconnected', async () => {
    const { call, answers } = answerWhenTold<[string], ModelProviderList>();
    await drawProviders({ logOutOfProvider: call });
    await userEvent.click(findProviderButton('ChatGPT', 'Disconnect'));
    const enterKey = findProviderButton('Claude API', 'Enter key');
    enterKey.focus();

    answers[0]?.resolve(LIST_NO_CHATGPT);

    await screen.findByText('ChatGPT is disconnected.');
    await nextTick();
    expect(document.activeElement).toBe(enterKey);
  });

  it('leaves the focus on Disconnect when the user keeps the provider', async () => {
    await drawProviders({ logOutOfProvider: () => Promise.resolve(LIST) });

    await userEvent.click(findProviderButton('ChatGPT', 'Disconnect'));
    await vi.waitFor(() => {
      expect(findProviderButton('ChatGPT', 'Disconnect').getAttribute('aria-disabled')).toBeNull();
    });
    await nextTick();

    expect(document.activeElement).toBe(findProviderButton('ChatGPT', 'Disconnect'));
  });

  it('opens the page that gives a key of a provider in the browser', async () => {
    const { devaim } = await drawProviders({ openExternal: () => Promise.resolve() });

    await userEvent.click(findProviderButton('Claude API', 'Get a key'));

    expect(devaim.openExternal.mock.calls).toEqual([['https://console.anthropic.com/settings/keys']]);
  });

  it('opens the sign-in dialog of a provider, which gives the focus back on Cancel; once signed in, says so, forgets why its last change failed and reads everything again', async () => {
    const { devaim } = await drawProviders({
      setProviderEnabled: () => Promise.reject(new Error('EACCES')),
      fetchSettings: () => Promise.resolve(SETTINGS),
      fetchProviderSignInMethods: () => Promise.resolve([{ id: 'key', type: 'key', label: 'API key', form: [] }]),
      connectProviderWithApiKey: () => Promise.resolve(LIST),
    });
    await userEvent.click(findSwitch('Use GitHub Copilot'));
    await screen.findByRole('alert');
    const readsBefore = [devaim.fetchVertexStatus, devaim.fetchClaudeSubscription, devaim.listModelProviders].map(
      (read) => read.mock.calls.length,
    );

    await userEvent.click(findProviderButton('GitHub Copilot', 'Sign in'));
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'Sign in to GitHub Copilot' })).getByRole('button', { name: 'Cancel' }),
    );
    const afterCancel = {
      dialogs: screen.queryAllByRole('dialog').length,
      focused: document.activeElement === findProviderButton('GitHub Copilot', 'Sign in'),
      alerts: screen.queryAllByRole('alert').length,
    };
    await userEvent.click(findProviderButton('GitHub Copilot', 'Sign in'));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to GitHub Copilot' });
    await userEvent.type(await within(dialog).findByLabelText('API key'), 'sk-copilot-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save key' }));

    await vi.waitFor(() => {
      expect(
        [devaim.fetchVertexStatus, devaim.fetchClaudeSubscription, devaim.listModelProviders].map((read) => read.mock.calls.length),
      ).toEqual(readsBefore.map((count) => count + 1));
    });
    expect({
      afterCancel,
      connected: devaim.connectProviderWithApiKey.mock.calls,
      dialogs: screen.queryAllByRole('dialog').length,
      alerts: screen.queryAllByRole('alert').length,
      isSaid: screen.queryByText('GitHub Copilot is connected.') !== null,
    }).toEqual({
      afterCancel: { dialogs: 0, focused: true, alerts: 1 },
      connected: [['github-copilot', 'sk-copilot-1', {}]],
      dialogs: 0,
      alerts: 0,
      isSaid: true,
    });
  });

  it('opens the key dialog of a provider; once the key is saved, says so, forgets why its last change failed and tells the models changed', async () => {
    const failure = new UserFacingError('errors.providers.noKeyInClipboard');
    const { devaim } = await drawProviders({
      saveProviderKeyFromClipboard: () => Promise.reject(failure),
      saveProviderKey: () => Promise.resolve(LIST),
    });
    await userEvent.click(findProviderButton('Claude API', 'Paste key from clipboard'));
    await screen.findByRole('alert');
    const reads = devaim.listModelProviders.mock.calls.length;

    await userEvent.click(findProviderButton('Claude API', 'Enter key'));
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'API key for Claude API' })).getByRole('button', { name: 'Cancel' }),
    );
    const afterCancel = {
      dialogs: screen.queryAllByRole('dialog').length,
      focused: document.activeElement === findProviderButton('Claude API', 'Enter key'),
      alerts: screen.queryAllByRole('alert').length,
    };
    await userEvent.click(findProviderButton('Claude API', 'Enter key'));
    const dialog = await screen.findByRole('dialog', { name: 'API key for Claude API' });
    await userEvent.type(within(dialog).getByLabelText('API key'), 'sk-ant-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save key' }));

    await screen.findByText('Claude API is connected.');
    expect({
      afterCancel,
      saved: devaim.saveProviderKey.mock.calls,
      dialogs: screen.queryAllByRole('dialog').length,
      alerts: screen.queryAllByRole('alert').length,
      isSaid: screen.queryByText('Claude API is connected.') !== null,
      reads: devaim.listModelProviders.mock.calls.length - reads,
    }).toEqual({
      afterCancel: { dialogs: 0, focused: true, alerts: 1 },
      saved: [['anthropic', 'sk-ant-1']],
      dialogs: 0,
      alerts: 0,
      isSaid: true,
      reads: 0,
    });
  });

  it('says again that a provider is connected when the dialog saves another key, in the same words', async () => {
    await drawProviders({ saveProviderKey: () => Promise.resolve(LIST) });
    const words: Array<ChildNode | null> = [];

    for (let save = 0; save < 2; save += 1) {
      await userEvent.click(findProviderButton('Claude API', 'Enter key'));
      const dialog = await screen.findByRole('dialog', { name: 'API key for Claude API' });
      await userEvent.type(within(dialog).getByLabelText('API key'), 'sk-ant-1');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save key' }));
      await vi.waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      words.push(screen.getByText('Claude API is connected.').firstChild);
    }

    // A screen reader says words written again, not words that stay.
    expect(words[1]).not.toBe(words[0]);
  });
});

function findVertexField(name: 'Project ID' | 'Region'): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('textbox', { name });
}

function findSave(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Save the Vertex AI project' });
}

function countReads(devaim: FakeDevaim): number[] {
  return [devaim.fetchVertexStatus, devaim.fetchClaudeSubscription, devaim.listModelProviders].map((read) => read.mock.calls.length);
}

describe('ModelProvidersView: Vertex AI', () => {
  it('keeps what the user typed while the section reads again and the settings change, as the user approved, and saves it trimmed', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { app, devaim } = await drawProviders({ updateSettings: call });

    await userEvent.type(findVertexField('Project ID'), ' acme-ai ');
    await readModelProvidersAgain(app.data.queryClient);
    writeSettings(app.data.queryClient, { ...SETTINGS, vertexProjectId: 'from-elsewhere', vertexLocation: 'europe-west4' });
    await nextTick();
    const fields = { projectId: findVertexField('Project ID').value, location: findVertexField('Region').value };
    await userEvent.click(findSave());
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });

    expect({ fields, reads: countReads(devaim), sent: call.mock.calls }).toEqual({
      fields: { projectId: ' acme-ai ', location: 'europe-west4' },
      // The show, then the new project and region, which the providers and Vertex AI read from.
      reads: [3, 2, 3],
      sent: [[{ vertexProjectId: 'acme-ai', vertexLocation: 'europe-west4' }]],
    });
  });

  it('says that Save is busy while it saves, keeping its focus, as the user approved, then says it is saved', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { section } = await drawProviders({ updateSettings: call });

    await userEvent.click(findSave());
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileSaved = { markup: describeSection(section()), isFocused: document.activeElement === findSave() };
    answers[0]?.resolve({ ...SETTINGS, vertexProjectId: 'acme-ai' });

    await vi.waitFor(() => {
      expect(findSave().getAttribute('aria-disabled')).toBeNull();
    });
    await nextTick();
    expect({
      whileSaved,
      isBusy: findSave().getAttribute('aria-disabled'),
      alerts: screen.queryAllByRole('alert').length,
      said: screen.queryByText('The Vertex AI project is saved.')?.role,
    }).toEqual({
      whileSaved: { markup: describeExpected({ ...LOADED, isSavingVertex: true }), isFocused: true },
      isBusy: null,
      alerts: 0,
      said: 'status',
    });
  });

  it('says why the project was not saved under the card of Vertex AI, each time, as the user approved, and keeps the typing', async () => {
    const failure = new Error('EACCES: permission denied');
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { section } = await drawProviders({ updateSettings: call, fetchSettings: () => Promise.resolve(SETTINGS) });
    await userEvent.type(findVertexField('Project ID'), 'acme-ai');

    await userEvent.click(findSave());
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.reject(failure);
    await screen.findByRole('alert');
    await vi.waitFor(() => {
      expect(findSave().getAttribute('aria-disabled')).toBeNull();
    });
    const first = {
      markup: describeSection(section()),
      projectId: findVertexField('Project ID').value,
      isFocused: document.activeElement === findSave(),
    };
    await userEvent.click(findSave());
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    const alertsWhileSaved = screen.queryAllByRole('alert').length;
    answers[1]?.reject(failure);
    await screen.findByRole('alert');

    expect({ first, alertsWhileSaved }).toEqual({
      first: { markup: describeExpected({ ...LOADED, errors: { 'google-vertex': failure } }), projectId: 'acme-ai', isFocused: true },
      alertsWhileSaved: 0,
    });
  });

  it('saves the project when its form is sent, and keeps the window in place', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    await drawProviders({ updateSettings: call });
    const submit = new Event('submit', { cancelable: true });

    findVertexField('Project ID').closest('form')?.dispatchEvent(submit);

    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    expect(submit.defaultPrevented).toBe(true);
  });

  it('runs the install of the Google Cloud CLI in the terminal under the card, and reads everything again once it ends', async () => {
    const { devaim, section } = await drawProviders({
      fetchVertexStatus: () => Promise.resolve(VERTEX_NO_GCLOUD),
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECT),
    });
    const terminal = section().querySelectorAll('[role="region"]')[0];

    await userEvent.click(findProviderButton('Vertex AI', 'Install'));
    await vi.waitUntil(() => devaim.startTerminal.mock.calls.length === 1);
    devaim.emit('terminalExit', { sessionId: 'global:gcloud-install', launchId: 1, exitCode: 0 });
    await vi.waitFor(() => {
      expect(countReads(devaim)).toEqual([2, 2, 2]);
    });

    expect({
      starts: devaim.startTerminal.mock.calls.map(([{ projectId, kind }]) => ({ projectId, kind })),
      steps: terminal?.querySelector('p')?.textContent,
      isUnderVertex: terminal?.previousElementSibling?.previousElementSibling?.querySelector('h3')?.textContent,
      refreshes: devaim.listModels.mock.calls,
    }).toEqual({
      starts: [{ projectId: null, kind: 'gcloud-install' }],
      steps: 'devaim installs the Google Cloud CLI. It takes a few minutes, and may ask for your password.',
      isUnderVertex: 'Vertex AI',
      refreshes: [[true]],
    });
  });

  it('runs the Google sign-in in the terminal under the card', async () => {
    const { devaim } = await drawProviders();

    await userEvent.click(findProviderButton('Vertex AI', 'Sign in with Google'));

    await vi.waitUntil(() => devaim.startTerminal.mock.calls.length === 1);
    expect(devaim.startTerminal.mock.calls.map(([{ kind }]) => kind)).toEqual(['gcloud-login']);
  });
});

describe('ModelProvidersView: the Claude plan', () => {
  it('connects the agents: Connect keeps the focus and says it connects, as the user approved; once connected, the focus goes to the card', async () => {
    const { call, answers } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    const { section } = await drawProviders({
      connectClaudeSubscription: call,
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECT),
    });
    const connect = () => findProviderButton('Claude Code (via OpenCode)', /^Connect/);

    await userEvent.click(connect());
    await userEvent.click(connect());
    const whileConnecting = {
      markup: describeSection(section()),
      isFocused: document.activeElement === connect(),
      calls: call.mock.calls.length,
    };
    answers[0]?.resolve(CLAUDE_CONNECTED);

    const title = () => screen.getByRole('heading', { level: 3, name: 'Claude Code (via OpenCode)' });
    expect({
      whileConnecting,
      isTitleFocused: await waitForFocus(title),
      markup: describeSection(section()),
    }).toEqual({
      whileConnecting: {
        markup: describeExpected({
          ...LOADED,
          claude: CLAUDE_CONNECT,
          claudeChange: { isConnecting: true },
          claudeStatus: text('settings.providers.connectingClaude'),
        }),
        isFocused: true,
        calls: 1,
      },
      isTitleFocused: true,
      markup: describeExpected({ ...LOADED, claude: CLAUDE_CONNECTED, claudeStatus: text('common.connected') }),
    });
  });

  it('says why the connection failed, empties the status line and leaves the focus on Connect, until the plan is read again', async () => {
    const failure = new UserFacingError('errors.claudeSubscription.claudeCodeSignedOut');
    const { app, section } = await drawProviders({
      connectClaudeSubscription: () => Promise.reject(failure),
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_PROBLEM),
    });
    const connect = () => findProviderButton('Claude Code (via OpenCode)', 'Connect');

    await userEvent.click(connect());
    await screen.findByText(/^Claude Code is not signed in for OpenCode/);
    const failed = { markup: describeSection(section()), isFocused: document.activeElement === connect() };
    await readModelProvidersAgain(app.data.queryClient);
    await nextTick();

    expect({ failed, read: describeSection(section()) }).toEqual({
      failed: {
        markup: describeExpected({ ...LOADED, claude: CLAUDE_PROBLEM, claudeChange: { error: failure }, claudeStatus: null }),
        isFocused: true,
      },
      read: describeExpected({ ...LOADED, claude: CLAUDE_PROBLEM }),
    });
  });

  it('brings into view why the connection failed, but not the problem that a read of the plan finds', async () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
    const { app } = await drawProviders({
      connectClaudeSubscription: () => Promise.reject(new UserFacingError('errors.claudeSubscription.claudeCodeSignedOut')),
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_PROBLEM),
    });
    await userEvent.click(findProviderButton('Claude Code (via OpenCode)', 'Connect'));
    const failure = await screen.findByText(/^Claude Code is not signed in for OpenCode/);

    await readModelProvidersAgain(app.data.queryClient);
    await nextTick();

    expect({ problem: screen.queryAllByRole('alert').length, scrolledTo: scrollIntoView.mock.contexts }).toEqual({
      problem: 1,
      scrolledTo: [failure],
    });
  });

  it('follows a connection the main process runs, as when the user comes back to the section, then gives the focus to the card', async () => {
    const { call, answers } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    const { section } = await drawProviders({
      connectClaudeSubscription: call,
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTING),
    });
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileConnecting = describeSection(section());

    answers[0]?.resolve(CLAUDE_CONNECTED);

    expect({
      whileConnecting,
      isTitleFocused: await waitForFocus(() => screen.getByRole('heading', { level: 3, name: 'Claude Code (via OpenCode)' })),
    }).toEqual({
      whileConnecting: describeExpected({
        ...LOADED,
        claude: CLAUDE_CONNECTING,
        claudeChange: { isConnecting: true },
        claudeStatus: text('settings.providers.connectingClaude'),
      }),
      isTitleFocused: true,
    });
  });

  it('disconnects the agents once the user confirmed: the status line says so, and the focus goes to the card', async () => {
    const { section } = await drawProviders({
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTED),
      disconnectClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECT),
    });

    await userEvent.click(findProviderButton('Claude Code (via OpenCode)', 'Disconnect'));

    expect({
      isTitleFocused: await waitForFocus(() => screen.getByRole('heading', { level: 3, name: 'Claude Code (via OpenCode)' })),
      markup: describeSection(section()),
    }).toEqual({
      isTitleFocused: true,
      markup: describeExpected({ ...LOADED, claude: CLAUDE_CONNECT, claudeStatus: text('settings.providers.disconnected') }),
    });
  });

  it('keeps the focus on Disconnect while the agents are disconnected, and ignores a second press', async () => {
    const { call } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    await drawProviders({ fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTED), disconnectClaudeSubscription: call });
    const disconnect = findProviderButton('Claude Code (via OpenCode)', 'Disconnect');

    await userEvent.click(disconnect);
    await userEvent.click(disconnect);

    expect({
      calls: call.mock.calls.length,
      isFocused: document.activeElement === disconnect,
      unavailable: disconnect.getAttribute('aria-disabled'),
    }).toEqual({ calls: 1, isFocused: true, unavailable: 'true' });
  });

  it('says why the agents were not disconnected, each time, and keeps the focus on Disconnect', async () => {
    const failure = new Error('OpenCode did not answer');
    const { section } = await drawProviders({
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTED),
      disconnectClaudeSubscription: () => Promise.reject(failure),
    });
    const disconnect = () => findProviderButton('Claude Code (via OpenCode)', 'Disconnect');

    await userEvent.click(disconnect());
    const reason = await screen.findByRole('alert');
    const first = { markup: describeSection(section()), isFocused: document.activeElement === disconnect() };
    await userEvent.click(disconnect());
    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).not.toBe(reason);
    });

    expect({ ...first }).toEqual({
      markup: describeExpected({ ...LOADED, claude: CLAUDE_CONNECTED, claudeChange: { error: failure } }),
      isFocused: true,
    });
  });

  it.each([
    {
      button: 'Install',
      kind: 'claude-install',
      steps: 'devaim installs Claude Code with the installer of Anthropic. It takes a minute.',
      setup: CLAUDE_INSTALL,
    },
    {
      button: 'Sign in',
      kind: 'claude-login',
      steps: 'Follow the steps in the terminal to sign in to Claude Code, then come back here.',
      setup: CLAUDE_SIGN_IN,
    },
  ])(
    'runs $kind in the terminal under the card of the Claude plan, and reads everything again once it ends',
    async ({ button, kind, steps, setup }) => {
      const { devaim, section } = await drawProviders({ fetchClaudeSubscription: () => Promise.resolve(setup) });
      const terminal = section().querySelectorAll('[role="region"]')[1];

      await userEvent.click(findProviderButton('Claude Code (via OpenCode)', button));
      await vi.waitUntil(() => devaim.startTerminal.mock.calls.length === 1);
      const shownSteps = terminal?.querySelector('p')?.textContent;
      devaim.emit('terminalExit', { sessionId: `global:${kind}`, launchId: 1, exitCode: 0 });

      await vi.waitFor(() => {
        expect(countReads(devaim)).toEqual([2, 2, 2]);
      });
      expect({
        kinds: devaim.startTerminal.mock.calls.map(([request]) => request.kind),
        steps: shownSteps,
        refreshes: devaim.listModels.mock.calls,
      }).toEqual({
        kinds: [kind],
        steps,
        refreshes: [[true]],
      });
    },
  );

  it('opens Settings → Accounts from the link of the card', async () => {
    const { onOpenAccounts } = await drawProviders();

    await userEvent.click(screen.getByRole('button', { name: 'Log out of Claude Code in Accounts' }));

    expect(onOpenAccounts).toHaveBeenCalledOnce();
  });
});

// A card of each read, whose button has the focus while the read fails.
const FOCUSED_CARDS = { vertex: 'Vertex AI', claude: 'Claude Code (via OpenCode)', providers: 'Claude API' };

describe('ModelProvidersView: the reads', () => {
  it('keeps the cards, and the focus, while the section reads again, as the user approved', async () => {
    const vertex = answerWhenTold<[], VertexStatus>();
    const providers = answerWhenTold<[], ModelProviderList>();
    const { app, section } = await drawProviders({
      fetchVertexStatus: vi.fn().mockResolvedValueOnce(VERTEX_SIGNED_OUT).mockImplementation(vertex.call),
      listModelProviders: vi.fn().mockResolvedValueOnce(LIST).mockImplementation(providers.call),
    });
    const paste = () => findProviderButton('Claude API', 'Paste key from clipboard');
    paste().focus();

    void readModelProvidersAgain(app.data.queryClient);
    await vi.waitFor(() => {
      expect(providers.answers).toHaveLength(1);
    });
    const whileRead = { markup: describeSection(section()), isFocused: document.activeElement === paste() };
    vertex.answers[0]?.resolve(VERTEX_CONNECTED);
    providers.answers[0]?.resolve(LIST_NO_CHATGPT);
    await vi.waitFor(() => {
      expect(within(findCard('ChatGPT')).getByText('Not connected')).toBeDefined();
    });

    expect({ whileRead, markup: describeSection(section()), isFocused: document.activeElement === paste() }).toEqual({
      whileRead: { markup: describeExpected(LOADED), isFocused: true },
      markup: describeExpected({ ...LOADED, vertex: VERTEX_CONNECTED, providers: LIST_NO_CHATGPT }),
      isFocused: true,
    });
  });

  it.each([
    { card: 'the card of Vertex AI', read: 'fetchVertexStatus', answer: VERTEX_SIGNED_OUT, area: 'vertex' },
    { card: 'the card of the Claude plan', read: 'fetchClaudeSubscription', answer: CLAUDE_INSTALL, area: 'claude' },
    { card: 'the cards of the providers and their warning', read: 'listModelProviders', answer: LIST_WARNING, area: 'providers' },
  ] as const)(
    'keeps $card and the focus when a later read fails, with the reason above, until a read works',
    async ({ read, answer, area }) => {
      const failure = new Error('read crashed');
      const call = vi.fn().mockResolvedValueOnce(answer).mockRejectedValueOnce(failure).mockResolvedValue(answer);
      const { app, section } = await drawProviders({ [read]: call });
      const focused = findProviderButton(FOCUSED_CARDS[area], /^(Paste|Install|Sign in)/);
      focused.focus();

      await readModelProvidersAgain(app.data.queryClient);
      await nextTick();
      const failed = describeSection(section());
      await readModelProvidersAgain(app.data.queryClient);
      await nextTick();

      expect({ failed, read: describeSection(section()), isFocused: document.activeElement === focused }).toEqual({
        failed: describeExpected({ ...LOADED, [area]: answer, readErrors: { [area]: failure } }),
        read: describeExpected({ ...LOADED, [area]: answer }),
        isFocused: true,
      });
    },
  );

  it('follows the settings live: a provider turned off elsewhere shows off at once', async () => {
    const { app } = await drawProviders();

    writeSettings(app.data.queryClient, { ...SETTINGS, disabledProviderIds: ['mistral', 'openai'] });
    await nextTick();

    expect({ isOn: findSwitch('Use ChatGPT').checked, off: within(findCard('ChatGPT')).queryByText('Off') !== null }).toEqual({
      isOn: false,
      off: true,
    });
  });

  it.each([
    { label: 'read', calls: {} },
    {
      label: 'with every error and the warning',
      calls: {
        fetchVertexStatus: () => Promise.reject(new Error('gcloud crashed')),
        fetchClaudeSubscription: () => Promise.resolve(CLAUDE_PROBLEM),
        listModelProviders: () => Promise.resolve(LIST_WARNING),
        setProviderEnabled: () => Promise.reject(new Error('EACCES')),
        fetchSettings: () => Promise.resolve(SETTINGS),
      },
    },
  ])('has no accessibility violations, $label', async ({ calls }) => {
    const { section } = await drawProviders(calls);
    if ('setProviderEnabled' in calls) await userEvent.click(findSwitch('Use ChatGPT'));

    expect(await listAxeViolations(section())).toEqual([]);
  });
});
