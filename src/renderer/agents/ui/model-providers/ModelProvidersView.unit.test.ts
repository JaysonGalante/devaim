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
const CLAUDE_NO_PLAN = generateClaudeSubscription({
  plan: null,
  isSignedInWithoutPlan: true,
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
    label: 'Claude subscription',
    company: 'Anthropic',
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

// What a card area shows: "Loading…" until its first read, why its last read failed, or what it read.
type OldArea<Data> = 'loading' | { readonly error: unknown } | Data;

interface OldState {
  readonly freeModels?: boolean;
  readonly freeModelsError?: unknown;
  readonly vertex?: OldArea<VertexStatus>;
  readonly claude?: OldArea<ClaudeSubscriptionSetup>;
  readonly providers?: OldArea<ModelProviderList>;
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
}

// The state of the old section once each card is read.
const LOADED: OldState = { vertex: VERTEX_SIGNED_OUT, claude: CLAUDE_INSTALL, providers: LIST };

// The markup of the old section (settings/providers-section.ts, claude-subscription-card.ts and provider-switch.ts,
// deleted when the section moved to Vue), written from the old code and checked against the old section rendered in
// each state of the capture, in English and French. A hidden alert or hint kept its last text, which no one sees or
// hears: the builder draws it empty.
function buildOldSection(
  language: Language,
  {
    freeModels = false,
    freeModelsError = null,
    vertex = 'loading',
    claude = 'loading',
    providers = 'loading',
    turnedOff = ['mistral'],
    saving = [],
    errors = {},
    claudeStatus = null,
    claudeChange = {},
    isWaitingForOpenRouter = false,
  }: OldState,
): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  const say = (error: unknown) => render(isText(error) ? error : describeError(error));
  const disabled = (isDisabled: boolean): Record<string, string> => (isDisabled ? { disabled: '' } : {});
  const isOn = (providerId: string) => !turnedOff.includes(providerId);
  const alert = (error: unknown) =>
    error === null || error === undefined
      ? element('p', { class: 'form-error', role: 'alert', hidden: '' })
      : element('p', { class: 'form-error', role: 'alert' }, say(error));
  const pill = (label: string, tone: string) => element('span', { class: `pill tone-${tone}` }, label);
  const off = (providerId: string) => (isOn(providerId) ? null : pill(t('settings.providers.off'), 'neutral'));
  const button = (
    label: string,
    { variant, type = 'button', isDisabled = false }: { variant?: string; type?: string; isDisabled?: boolean } = {},
  ) =>
    element(
      'button',
      { class: variant ? `button button-${variant} button-small` : 'button button-small', type, ...disabled(isDisabled) },
      label,
    );
  const providerSwitch = (providerId: string, label: string) =>
    element('input', {
      class: 'switch',
      type: 'checkbox',
      role: 'switch',
      'aria-label': t('settings.providers.useProvider', { provider: label }),
      'data-focus-key': `provider-switch-${providerId}`,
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
  const area = <Data>(shown: OldArea<Data>, draw: (data: Data) => HTMLElement[], attributes: Record<string, string> = {}) => {
    if (shown === 'loading')
      return element('div', { ...attributes, 'aria-busy': 'true' }, element('p', { class: 'muted' }, t('shared.blocks.loading')));
    if (typeof shown === 'object' && shown !== null && 'error' in shown) return element('div', attributes, alert(shown.error));
    return element('div', attributes, ...draw(shown));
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
      'label',
      { class: 'field' },
      element('span', { class: 'field-label' }, label),
      element('input', { id, class: 'input mono', type: 'text', autocomplete: 'off', spellcheck: 'false', ...attributes }),
    );
  const vertexCard = (status: VertexStatus) => {
    const on = isOn('google-vertex');
    const isConnected = status.isSignedIn && status.projectId !== '';
    return element(
      'section',
      { class: 'card' },
      element(
        'div',
        { class: 'card-header' },
        element('h3', { class: 'card-title' }, 'Vertex AI'),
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
          status.isGcloudInstalled ? null : button(t('settings.providers.install'), { isDisabled: !on }),
        ),
        step(
          status.isSignedIn,
          t('settings.providers.googleSignInTitle'),
          'settings.providers.done',
          status.isGcloudInstalled
            ? button(t(status.isSignedIn ? 'settings.providers.signInAgain' : 'settings.providers.signInWithGoogle'), { isDisabled: !on })
            : null,
        ),
        step(
          status.projectId !== '',
          t('settings.providers.chooseProject'),
          'settings.providers.done',
          element(
            'form',
            { class: 'vertex-form' },
            field('vertex-project', t('settings.providers.projectId'), { placeholder: 'my-company-ai', ...disabled(!on) }),
            field('vertex-location', t('settings.providers.region'), disabled(!on)),
            button(t('common.save'), { type: 'submit', isDisabled: !on }),
          ),
        ),
      ),
      element('p', { class: 'field-hint' }, t('settings.providers.vertexRoleHint')),
    );
  };
  const claudeCard = (setup: ClaudeSubscriptionSetup) => {
    const on = isOn('claude-agent');
    const { isConnecting = false, error = setup.connectProblem } = claudeChange;
    const stepTitle = { install: 'installStep', 'sign-in': 'signInStep', connect: 'connectStep' } as const;
    const stepActions = (
      kind: ClaudeSubscriptionSetup['steps'][number]['kind'],
      isDone: boolean,
      isOffered: boolean,
    ): Array<HTMLElement | null> => {
      if (kind === 'sign-in' && setup.isSignedInWithoutPlan)
        return [
          element('span', { class: 'muted' }, t('settings.claudeSubscription.noPlan')),
          button(t('settings.claudeSubscription.signIn'), { isDisabled: !on }),
        ];
      if (kind === 'sign-in' && isDone && setup.plan)
        return [
          element(
            'span',
            { class: 'muted' },
            t('settings.claudeSubscription.plan', { plan: setup.plan.charAt(0).toUpperCase() + setup.plan.slice(1) }),
          ),
        ];
      if (!isOffered) return [];
      if (kind === 'install') return [button(t('settings.claudeSubscription.install'), { isDisabled: !on })];
      if (kind === 'sign-in') return [button(t('settings.claudeSubscription.signIn'), { isDisabled: !on })];
      return [
        button(t(isConnecting ? 'settings.claudeSubscription.connecting' : 'settings.claudeSubscription.connect'), {
          isDisabled: !on || isConnecting,
        }),
      ];
    };
    return element(
      'article',
      { class: 'card' },
      element(
        'div',
        { class: 'card-header' },
        element('h3', { class: 'card-title', tabindex: '-1' }, t('domain.providers.claudeAgent.label')),
        element('span', { class: 'muted' }, 'Anthropic'),
        setup.state === 'connected'
          ? pill(t('common.connected'), 'success')
          : setup.state === 'signed-out'
            ? pill(t('settings.claudeSubscription.signedOut'), 'warning')
            : pill(t('common.notConnected'), 'neutral'),
        off('claude-agent'),
        providerSwitch('claude-agent', t('domain.providers.claudeAgent.label')),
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
        ? element('div', { class: 'card-actions' }, button(t('settings.claudeSubscription.disconnect'), { variant: 'quiet' }))
        : null,
    );
  };
  const providerCard = (provider: ModelProvider) => {
    const on = isOn(provider.id);
    const connectButtons = (): Array<HTMLElement | null> => {
      if (provider.connectMethod === 'browser-sign-in')
        return [button(t(provider.connection ? 'settings.providers.signInAgain' : 'settings.providers.signIn'), { isDisabled: !on })];
      if (provider.connectMethod === 'openrouter-sign-in')
        return [
          button(
            isWaitingForOpenRouter
              ? t('settings.providers.waitingForBrowser')
              : t(provider.connection ? 'settings.providers.signInAgain' : 'settings.providers.signInWithOpenRouter'),
            { isDisabled: !on || isWaitingForOpenRouter },
          ),
        ];
      if (provider.connectMethod === 'api-key')
        return [
          button(t('settings.providers.enterKey'), { isDisabled: !on }),
          provider.keyPageUrl ? button(t('settings.providers.getKey'), { variant: 'quiet', isDisabled: !on }) : null,
          button(t('settings.providers.pasteKey'), { variant: 'quiet', isDisabled: !on }),
        ];
      return [];
    };
    return element(
      'article',
      { class: 'card provider-card' },
      element(
        'div',
        { class: 'card-header' },
        element('h3', { class: 'card-title' }, provider.label),
        provider.company && provider.company !== provider.label
          ? element('span', { class: 'muted provider-company' }, provider.company)
          : null,
        providerSwitch(provider.id, provider.label),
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
        provider.canLogOut ? button(t('settings.providers.disconnect'), { variant: 'quiet' }) : null,
      ),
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
        element('span', { class: 'muted' }, t('settings.providers.freeModelsHint')),
      ),
      element('input', { id: 'free-models', class: 'switch', type: 'checkbox', role: 'switch' }),
    ),
    alert(freeModelsError),
    area(vertex, (status) => [vertexCard(status)]),
    alert(errors['google-vertex']),
    terminal(),
    area(claude, (setup) => [claudeCard(setup)]),
    alert(errors['claude-agent']),
    element('p', { class: 'visually-hidden', role: 'status' }, claudeStatus === null ? '' : render(claudeStatus)),
    terminal(),
    element('h3', { class: 'settings-subtitle' }, t('settings.providers.otherProviders')),
    alert(null),
    shownWarning === null
      ? element('p', { class: 'banner banner-inline', role: 'status', hidden: '' })
      : element('p', { class: 'banner banner-inline', role: 'status' }, render(shownWarning)),
    area(
      providers,
      (list) =>
        list.providers.filter(({ connectMethod }) => connectMethod !== 'google-cloud' && connectMethod !== 'claude-code').map(providerCard),
      { class: 'provider-grid' },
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
// should. Vue writes the classes a component is given after or before its own: the order changes nothing. A text split
// in two nodes reads as one.
function describeSection(section: Element): Markup | null {
  const merged = section.cloneNode(true);
  merged.normalize();
  return describeMarkup(merged, (name, value) => {
    if (name === 'id' || name === 'for' || name === 'aria-labelledby' || name === 'aria-describedby') return '(id)';
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

// What the Vue section changes that no one sees: the switches lost the key the old window found them again by; the
// fields of BaseField are a div with their label, and each holds a hidden error line after its control.
function withInvisibleChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  for (const providerSwitch of changed.querySelectorAll('[data-focus-key]')) providerSwitch.removeAttribute('data-focus-key');
  for (const field of changed.querySelectorAll('label.field')) {
    const label = field.querySelector('span.field-label');
    const control = field.querySelector('input');
    if (!label || !control) continue;
    field.replaceWith(
      element(
        'div',
        { class: 'field' },
        element('label', { class: 'field-label', for: control.id }, ...label.childNodes),
        control,
        element('p', { id: 'error', class: 'form-error', role: 'alert', hidden: '' }),
      ),
    );
  }
  return changed;
}

// What the user approved: the switch of the free models is named by its label, and described by its hint; Connect,
// the sign-in to OpenRouter and the Save of Vertex AI keep the focus while they run, unavailable rather than disabled;
// the warning of the providers is a BaseBanner, whose live region stays in the page.
function withApprovedChanges(section: HTMLElement, { isSavingVertex = false }: { isSavingVertex?: boolean } = {}): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  const hint = changed.querySelector('.switch-row .connector-text > .muted');
  hint?.setAttribute('id', 'hint');
  hint?.setAttribute('aria-hidden', 'true');
  changed.querySelector('.switch-row > input')?.setAttribute('aria-describedby', 'hint');
  const busy = [...changed.querySelectorAll('.setup-step > button, .provider-card .card-actions > button')].filter((button) =>
    ['Connecting…', 'Connexion…', 'Waiting for your browser…', 'En attente de votre navigateur…'].includes(button.textContent),
  );
  for (const button of busy) {
    button.removeAttribute('disabled');
    button.setAttribute('aria-disabled', 'true');
  }
  if (isSavingVertex) changed.querySelector('.vertex-form > button')?.setAttribute('aria-disabled', 'true');
  const warning = changed.querySelector('p.banner[role="status"]');
  warning?.replaceWith(
    warning.hasAttribute('hidden')
      ? element('div', { class: 'banner-region', role: 'status' })
      : element(
          'div',
          { class: 'banner-region', role: 'status' },
          element('div', { class: 'banner banner-inline' }, element('span', {}, ...warning.childNodes)),
        ),
  );
  return changed;
}

// What #219 changed for screen readers: the cards are articles named by their provider, their buttons name it too, and
// the form of Vertex AI has a name, and fields described by the role that the account needs.
function withNames(section: HTMLElement, language: Language): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  const render = createTextRenderer(language);
  for (const card of changed.querySelectorAll('.card:has(.card-header)')) {
    const provider = card.querySelector('h3')?.textContent ?? '';
    for (const button of card.querySelectorAll('.setup-step button, .card-actions > button')) {
      const key = findNameKey(button.textContent, provider, render);
      button.setAttribute('aria-label', render(text(key, { provider })));
    }
    card.querySelector('h3')?.setAttribute('id', 'title');
    const article = element('article', { class: card.className, 'aria-labelledby': 'title' }, ...card.childNodes);
    article.querySelector('form')?.setAttribute('aria-label', render(text('settings.providers.chooseProject')));
    for (const input of article.querySelectorAll('.vertex-form input')) input.setAttribute('aria-describedby', 'role');
    if (provider === 'Vertex AI') article.lastElementChild?.setAttribute('id', 'role');
    card.replaceWith(article);
  }
  return changed;
}

// What #219 changed under Other providers, as the user approved: why a change failed shows in the card of its provider,
// no longer above the cards, and a hidden status line says each change that worked. The titles can take the focus that
// Disconnect loses.
function withOutcomes(section: HTMLElement, { errors = {}, status = null }: OldState, language: Language): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  const render = createTextRenderer(language);
  const subtitle = changed.querySelector('.settings-subtitle');
  subtitle?.setAttribute('tabindex', '-1');
  subtitle?.nextElementSibling?.remove();
  changed.append(element('p', { class: 'visually-hidden', role: 'status' }, status === null ? '' : render(status)));
  for (const card of changed.querySelectorAll('.provider-card')) {
    const title = card.querySelector('h3');
    title?.setAttribute('tabindex', '-1');
    const error = errors[PROVIDERS.find(({ label }) => label === title?.textContent)?.id ?? ''];
    const alert = element('p', { class: 'form-error', role: 'alert' });
    if (error === undefined) alert.setAttribute('hidden', '');
    else alert.append(render(isText(error) ? error : describeError(error)));
    card.append(alert);
  }
  return changed;
}

// What #219 changed when a read fails, as the user approved: the reason shows above the cards, which stay once read.
function withReadErrors(section: HTMLElement, { readErrors = {} }: OldState): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  const areas = changed.querySelectorAll(':scope > div:not(.card, .inline-terminal-block, .banner-region)');
  for (const [index, error] of [readErrors.vertex, readErrors.claude, readErrors.providers].entries()) {
    const area = areas[index];
    const reason = area?.firstElementChild;
    if (reason?.matches('[role="alert"]')) area?.replaceWith(reason);
    else if (error) area?.before(element('p', { class: 'form-error', role: 'alert' }, error.message));
    else area?.before(element('p', { class: 'form-error', role: 'alert', hidden: '' }));
  }
  return changed;
}

// The name of a button, by its label, in a card. The label of the first sign-in to OpenRouter names it already.
function findNameKey(label: string, provider: string, render: (value: Text) => string): MessageKey {
  const isClaudePlan = provider === render(text('domain.providers.claudeAgent.label'));
  const keys: Array<[MessageKey, MessageKey]> = isClaudePlan
    ? [
        ['settings.claudeSubscription.install', 'settings.claudeSubscription.installLabel'],
        ['settings.claudeSubscription.signIn', 'settings.claudeSubscription.signInLabel'],
        ['settings.claudeSubscription.connect', 'settings.claudeSubscription.connectLabel'],
        ['settings.claudeSubscription.connecting', 'settings.claudeSubscription.connectingLabel'],
        ['settings.claudeSubscription.disconnect', 'settings.claudeSubscription.disconnectLabel'],
      ]
    : [
        ['settings.providers.install', 'settings.providers.installLabel'],
        ['settings.providers.signInWithGoogle', 'settings.providers.signInWithGoogleLabel'],
        ['common.save', 'settings.providers.saveProjectLabel'],
        ['settings.providers.signIn', 'settings.providers.signInLabel'],
        ['settings.providers.signInAgain', 'settings.providers.signInAgainLabel'],
        ['settings.providers.signInWithOpenRouter', 'settings.providers.signInWithOpenRouter'],
        ['settings.providers.waitingForBrowser', 'settings.providers.waitingForBrowserLabel'],
        ['settings.providers.enterKey', 'settings.providers.enterKeyLabel'],
        ['settings.providers.getKey', 'settings.providers.getKeyLabel'],
        ['settings.providers.pasteKey', 'settings.providers.pasteKeyLabel'],
        ['settings.providers.disconnect', 'settings.providers.disconnectLabel'],
      ];
  const found = keys.find(([labelKey]) => render(text(labelKey)) === label);
  if (!found) throw new Error(`No name for ${label}.`);
  return found[1];
}

function describeOld(state: OldState, { language = 'en', isSavingVertex }: { language?: Language; isSavingVertex?: boolean } = {}) {
  const old = withApprovedChanges(withInvisibleChanges(buildOldSection(language, state)), { isSavingVertex });
  return describeSection(withReadErrors(withOutcomes(withNames(old, language), state, language), state));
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
  readonly onModelsChange: ReturnType<typeof vi.fn>;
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
  const onModelsChange = vi.fn();
  const onOpenAccounts = vi.fn();
  const { host } = await app.mountScreen(ModelProvidersView, { onModelsChange, onOpenAccounts });
  const section = () => host.firstElementChild as HTMLElement;
  if (isRead) {
    await vi.waitFor(() => {
      expect(section().querySelectorAll('[aria-busy]')).toHaveLength(0);
    });
  }
  return { app, devaim, section, onModelsChange, onOpenAccounts };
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
  it.each<Language>(['en', 'fr'])(
    'draws "Loading…" in each card until its first read, then the markup of the old section, in %s',
    async (language) => {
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
        reading: describeOld({}, { language }),
        read: describeOld({ vertex: VERTEX_SIGNED_OUT, claude: CLAUDE_INSTALL, providers: LIST }, { language }),
      });
    },
  );

  it.each<{ label: string; calls: Partial<InvokeApi>; turnedOff?: readonly string[]; state: OldState }>([
    {
      label: 'with Vertex AI connected, Claude Code signed in without a plan, and no Mistral key',
      calls: { fetchVertexStatus: () => Promise.resolve(VERTEX_CONNECTED), fetchClaudeSubscription: () => Promise.resolve(CLAUDE_NO_PLAN) },
      state: { vertex: VERTEX_CONNECTED, claude: CLAUDE_NO_PLAN, providers: LIST },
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
  ])('draws the markup of the old section $label', async ({ calls, turnedOff, state }) => {
    const { section } = await drawProviders(calls, {
      settings: turnedOff === undefined ? SETTINGS : { ...SETTINGS, disabledProviderIds: [...turnedOff] },
    });

    expect(describeSection(section())).toEqual(describeOld(state));
  });
});

describe('ModelProvidersView: the names', () => {
  it.each<Language>(['en', 'fr'])('gives each button a name of its own, which starts with what it shows, in %s', async (language) => {
    const { section } = await drawProviders({ fetchClaudeSubscription: () => Promise.resolve(CLAUDE_NO_PLAN) }, { language });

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
  it('saves the free models at once, in the warning look, and tells the models changed once they are saved', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { section, onModelsChange } = await drawProviders({ updateSettings: call });

    await userEvent.click(findSwitch('OpenCode free models'));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileSaved = { markup: describeSection(section()), models: onModelsChange.mock.calls.length };
    answers[0]?.resolve({ ...SETTINGS, areFreeModelsEnabled: true });

    await vi.waitFor(() => {
      expect(onModelsChange).toHaveBeenCalledOnce();
    });
    expect({
      whileSaved,
      markup: describeSection(section()),
      sent: call.mock.calls,
      isOn: findSwitch('OpenCode free models').checked,
    }).toEqual({
      whileSaved: { markup: describeOld({ ...LOADED, freeModels: true }), models: 0 },
      markup: describeOld({ ...LOADED, freeModels: true }),
      sent: [[{ areFreeModelsEnabled: true }]],
      isOn: true,
    });
  });

  it('turns the free models back and says why each time they are not saved, with the focus kept on the switch', async () => {
    const failure = new Error('EACCES: permission denied');
    const { section, onModelsChange } = await drawProviders({ updateSettings: () => Promise.reject(failure) });
    const freeModels = findSwitch('OpenCode free models');

    await userEvent.click(freeModels);
    const reason = await screen.findByRole('alert');
    const first = { markup: describeSection(section()), isOn: freeModels.checked, isFocused: document.activeElement === freeModels };
    await userEvent.click(freeModels);
    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).not.toBe(reason);
    });

    expect({ first, isOn: freeModels.checked, models: onModelsChange.mock.calls.length }).toEqual({
      first: { markup: describeOld({ ...LOADED, freeModelsError: failure }), isOn: false, isFocused: true },
      isOn: false,
      models: 0,
    });
  });

  it.each([
    { card: 'of Vertex AI', name: 'Use Vertex AI', providerId: 'google-vertex' },
    { card: 'of the Claude plan', name: 'Use Claude subscription', providerId: 'claude-agent' },
    { card: 'of a provider', name: 'Use Claude API', providerId: 'anthropic' },
  ])(
    'saves the switch $card, unavailable with its card as before while saved, then gives it the focus back and tells the models changed',
    async ({ name, providerId }) => {
      const { call, answers } = answerWhenTold<[string, boolean], Settings>();
      const { section, onModelsChange } = await drawProviders({ setProviderEnabled: call });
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
        models: onModelsChange.mock.calls.length,
      }).toEqual({
        whileSaved: describeOld({ ...LOADED, saving: [providerId] }),
        isFocused: true,
        markup: describeOld({ ...LOADED, turnedOff: ['mistral', providerId] }),
        sent: [[providerId, false]],
        models: 1,
      });
    },
  );

  it.each([
    { label: 'under the card of Vertex AI', name: 'Use Vertex AI' },
    { label: 'under the card of the Claude plan', name: 'Use Claude subscription' },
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
    { label: 'under the card of the Claude plan', name: 'Use Claude subscription', providerId: 'claude-agent' },
    { label: 'in the card of another provider', name: 'Use ChatGPT', providerId: 'openai' },
  ])(
    'says why the switch of a provider was not saved $label, in view, turns it back and gives it the focus back',
    async ({ name, providerId }) => {
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
      const failure = new UserFacingError('errors.settings.keychainUnavailable');
      const { call, answers } = answerWhenTold<[string, boolean], Settings>();
      const { section, onModelsChange } = await drawProviders({ setProviderEnabled: call, fetchSettings: () => Promise.resolve(SETTINGS) });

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
        models: onModelsChange.mock.calls.length,
      }).toEqual({
        isFocused: true,
        isOn: true,
        markup: describeOld({ ...LOADED, errors: { [providerId]: failure } }),
        scrolledTo: [screen.getByRole('alert')],
        models: 0,
      });
    },
  );
});

describe('ModelProvidersView: the other providers', () => {
  it('says in the card of a provider why its key could not be pasted, reads the providers again, and keeps the focus on the button, as the user approved', async () => {
    const failure = new UserFacingError('errors.providers.noKeyInClipboard');
    const listModelProviders = vi.fn().mockResolvedValueOnce(LIST).mockResolvedValue(LIST_NO_CHATGPT);
    const { section, onModelsChange } = await drawProviders({
      listModelProviders,
      saveProviderKeyFromClipboard: () => Promise.reject(failure),
    });
    const paste = () => findProviderButton('Claude API', 'Paste key from clipboard');

    await userEvent.click(paste());
    await screen.findByText('The clipboard does not hold an API key. Copy the key, then try again.');

    expect({
      markup: describeSection(section()),
      isFocused: document.activeElement === paste(),
      models: onModelsChange.mock.calls.length,
    }).toEqual({
      markup: describeOld({ ...LOADED, providers: LIST_NO_CHATGPT, errors: { anthropic: failure } }),
      isFocused: true,
      models: 0,
    });
  });

  it('signs in to OpenRouter, keeping the focus on its button, which says it waits for the browser, as the user approved', async () => {
    const { call, answers } = answerWhenTold<[], ModelProviderList>();
    const { section, onModelsChange } = await drawProviders({ signInToOpenRouter: call });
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
      expect(onModelsChange).toHaveBeenCalledOnce();
    });
    expect({
      whileSigningIn,
      markup: describeSection(section()),
      isFocused: document.activeElement === button(),
      label: button().textContent,
    }).toEqual({
      whileSigningIn: { markup: describeOld({ ...LOADED, isWaitingForOpenRouter: true }), isFocused: true, calls: 1 },
      markup: describeOld({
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
      const { onModelsChange } = await drawProviders({ [method]: call });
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
      await vi.waitFor(() => {
        expect(onModelsChange).toHaveBeenCalledOnce();
      });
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
      markup: describeOld({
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
    const { onModelsChange } = await drawProviders({ logOutOfProvider: () => Promise.resolve(LIST) });

    await userEvent.click(findProviderButton('ChatGPT', 'Disconnect'));
    await vi.waitFor(() => {
      expect(onModelsChange).toHaveBeenCalledOnce();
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
    const { devaim, onModelsChange } = await drawProviders({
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
      models: onModelsChange.mock.calls.length,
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
      models: onModelsChange.mock.calls.length,
    }).toEqual({
      afterCancel: { dialogs: 0, focused: true, alerts: 1, models: 0 },
      connected: [['github-copilot', 'sk-copilot-1', {}]],
      dialogs: 0,
      alerts: 0,
      isSaid: true,
      models: 1,
    });
  });

  it('opens the key dialog of a provider; once the key is saved, says so, forgets why its last change failed and tells the models changed', async () => {
    const failure = new UserFacingError('errors.providers.noKeyInClipboard');
    const { devaim, onModelsChange } = await drawProviders({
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
      models: onModelsChange.mock.calls.length,
    };
    await userEvent.click(findProviderButton('Claude API', 'Enter key'));
    const dialog = await screen.findByRole('dialog', { name: 'API key for Claude API' });
    await userEvent.type(within(dialog).getByLabelText('API key'), 'sk-ant-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save key' }));

    await vi.waitFor(() => {
      expect(onModelsChange).toHaveBeenCalledOnce();
    });
    expect({
      afterCancel,
      saved: devaim.saveProviderKey.mock.calls,
      dialogs: screen.queryAllByRole('dialog').length,
      alerts: screen.queryAllByRole('alert').length,
      isSaid: screen.queryByText('Claude API is connected.') !== null,
      reads: devaim.listModelProviders.mock.calls.length - reads,
    }).toEqual({
      afterCancel: { dialogs: 0, focused: true, alerts: 1, models: 0 },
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

  it('says that Save is busy while it saves, keeping its focus, as the user approved, then says it is saved and tells the models changed', async () => {
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { section, onModelsChange } = await drawProviders({ updateSettings: call });

    await userEvent.click(findSave());
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileSaved = { markup: describeSection(section()), isFocused: document.activeElement === findSave() };
    answers[0]?.resolve({ ...SETTINGS, vertexProjectId: 'acme-ai' });

    await vi.waitFor(() => {
      expect(onModelsChange).toHaveBeenCalledOnce();
    });
    await nextTick();
    expect({
      whileSaved,
      isBusy: findSave().getAttribute('aria-disabled'),
      alerts: screen.queryAllByRole('alert').length,
      said: screen.queryByText('The Vertex AI project is saved.')?.role,
    }).toEqual({
      whileSaved: { markup: describeOld(LOADED, { isSavingVertex: true }), isFocused: true },
      isBusy: null,
      alerts: 0,
      said: 'status',
    });
  });

  it('says why the project was not saved under the card of Vertex AI, each time, as the user approved, and keeps the typing', async () => {
    const failure = new Error('EACCES: permission denied');
    const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { section, onModelsChange } = await drawProviders({ updateSettings: call, fetchSettings: () => Promise.resolve(SETTINGS) });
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

    expect({ first, alertsWhileSaved, models: onModelsChange.mock.calls.length }).toEqual({
      first: { markup: describeOld({ ...LOADED, errors: { 'google-vertex': failure } }), projectId: 'acme-ai', isFocused: true },
      alertsWhileSaved: 0,
      models: 0,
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
    const { devaim, section, onModelsChange } = await drawProviders({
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
      models: onModelsChange.mock.calls.length,
    }).toEqual({
      starts: [{ projectId: null, kind: 'gcloud-install' }],
      steps: 'devaim installs the Google Cloud CLI. It takes a few minutes, and may ask for your password.',
      isUnderVertex: 'Vertex AI',
      models: 1,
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
    const { section, onModelsChange } = await drawProviders({
      connectClaudeSubscription: call,
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECT),
    });
    const connect = () => findProviderButton('Claude subscription', /^Connect/);

    await userEvent.click(connect());
    await userEvent.click(connect());
    const whileConnecting = {
      markup: describeSection(section()),
      isFocused: document.activeElement === connect(),
      calls: call.mock.calls.length,
    };
    answers[0]?.resolve(CLAUDE_CONNECTED);

    const title = () => screen.getByRole('heading', { level: 3, name: 'Claude subscription' });
    expect({
      whileConnecting,
      isTitleFocused: await waitForFocus(title),
      markup: describeSection(section()),
      models: onModelsChange.mock.calls.length,
    }).toEqual({
      whileConnecting: {
        markup: describeOld({
          ...LOADED,
          claude: CLAUDE_CONNECT,
          claudeChange: { isConnecting: true },
          claudeStatus: text('settings.providers.connectingClaude'),
        }),
        isFocused: true,
        calls: 1,
      },
      isTitleFocused: true,
      markup: describeOld({ ...LOADED, claude: CLAUDE_CONNECTED, claudeStatus: text('common.connected') }),
      models: 1,
    });
  });

  it('says why the connection failed, empties the status line and leaves the focus on Connect, until the plan is read again', async () => {
    const failure = new UserFacingError('errors.claudeSubscription.claudeCodeSignedOut');
    const { app, section, onModelsChange } = await drawProviders({
      connectClaudeSubscription: () => Promise.reject(failure),
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_PROBLEM),
    });
    const connect = () => findProviderButton('Claude subscription', 'Connect');

    await userEvent.click(connect());
    await screen.findByText(/^Claude Code is not signed in for OpenCode/);
    const failed = { markup: describeSection(section()), isFocused: document.activeElement === connect() };
    await readModelProvidersAgain(app.data.queryClient);
    await nextTick();

    expect({ failed, read: describeSection(section()), models: onModelsChange.mock.calls.length }).toEqual({
      failed: {
        markup: describeOld({ ...LOADED, claude: CLAUDE_PROBLEM, claudeChange: { error: failure }, claudeStatus: null }),
        isFocused: true,
      },
      read: describeOld({ ...LOADED, claude: CLAUDE_PROBLEM }),
      models: 0,
    });
  });

  it('brings into view why the connection failed, but not the problem that a read of the plan finds', async () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
    const { app } = await drawProviders({
      connectClaudeSubscription: () => Promise.reject(new UserFacingError('errors.claudeSubscription.claudeCodeSignedOut')),
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_PROBLEM),
    });
    await userEvent.click(findProviderButton('Claude subscription', 'Connect'));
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
      isTitleFocused: await waitForFocus(() => screen.getByRole('heading', { level: 3, name: 'Claude subscription' })),
    }).toEqual({
      whileConnecting: describeOld({
        ...LOADED,
        claude: CLAUDE_CONNECTING,
        claudeChange: { isConnecting: true },
        claudeStatus: text('settings.providers.connectingClaude'),
      }),
      isTitleFocused: true,
    });
  });

  it('disconnects the agents once the user confirmed: the status line says so, and the focus goes to the card', async () => {
    const { section, onModelsChange } = await drawProviders({
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTED),
      disconnectClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECT),
    });

    await userEvent.click(findProviderButton('Claude subscription', 'Disconnect'));

    expect({
      isTitleFocused: await waitForFocus(() => screen.getByRole('heading', { level: 3, name: 'Claude subscription' })),
      markup: describeSection(section()),
      models: onModelsChange.mock.calls.length,
    }).toEqual({
      isTitleFocused: true,
      markup: describeOld({ ...LOADED, claude: CLAUDE_CONNECT, claudeStatus: text('settings.providers.disconnected') }),
      models: 1,
    });
  });

  it('keeps the focus on Disconnect while the agents are disconnected, and ignores a second press', async () => {
    const { call } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    await drawProviders({ fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTED), disconnectClaudeSubscription: call });
    const disconnect = findProviderButton('Claude subscription', 'Disconnect');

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
    const { section, onModelsChange } = await drawProviders({
      fetchClaudeSubscription: () => Promise.resolve(CLAUDE_CONNECTED),
      disconnectClaudeSubscription: () => Promise.reject(failure),
    });
    const disconnect = () => findProviderButton('Claude subscription', 'Disconnect');

    await userEvent.click(disconnect());
    const reason = await screen.findByRole('alert');
    const first = { markup: describeSection(section()), isFocused: document.activeElement === disconnect() };
    await userEvent.click(disconnect());
    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).not.toBe(reason);
    });

    expect({ ...first, models: onModelsChange.mock.calls.length }).toEqual({
      markup: describeOld({ ...LOADED, claude: CLAUDE_CONNECTED, claudeChange: { error: failure } }),
      isFocused: true,
      models: 0,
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
      steps: 'Your browser opens. Sign in with the Claude account of your plan, then come back here.',
      setup: CLAUDE_NO_PLAN,
    },
  ])(
    'runs $kind in the terminal under the card of the Claude plan, and reads everything again once it ends',
    async ({ button, kind, steps, setup }) => {
      const { devaim, section, onModelsChange } = await drawProviders({ fetchClaudeSubscription: () => Promise.resolve(setup) });
      const terminal = section().querySelectorAll('[role="region"]')[1];

      await userEvent.click(findProviderButton('Claude subscription', button));
      await vi.waitUntil(() => devaim.startTerminal.mock.calls.length === 1);
      const shownSteps = terminal?.querySelector('p')?.textContent;
      devaim.emit('terminalExit', { sessionId: `global:${kind}`, launchId: 1, exitCode: 0 });

      await vi.waitFor(() => {
        expect(countReads(devaim)).toEqual([2, 2, 2]);
      });
      expect({
        kinds: devaim.startTerminal.mock.calls.map(([request]) => request.kind),
        steps: shownSteps,
        models: onModelsChange.mock.calls.length,
      }).toEqual({
        kinds: [kind],
        steps,
        models: 1,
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
const FOCUSED_CARDS = { vertex: 'Vertex AI', claude: 'Claude subscription', providers: 'Claude API' };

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
      whileRead: { markup: describeOld(LOADED), isFocused: true },
      markup: describeOld({ ...LOADED, vertex: VERTEX_CONNECTED, providers: LIST_NO_CHATGPT }),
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
        failed: describeOld({ ...LOADED, [area]: answer, readErrors: { [area]: failure } }),
        read: describeOld({ ...LOADED, [area]: answer }),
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
