import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { ModelProvider, ModelProviderList, ProviderOAuthAttempt, ProviderOAuthStatus, ProviderSignInMethod } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type TranslationParams, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelProvider } from '#test-support/generators/model-providers.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import ProviderSignInView from './ProviderSignInView.vue';

const CHATGPT = generateModelProvider({ id: 'openai', label: 'ChatGPT', connectMethod: 'browser-sign-in' });
const COPILOT = generateModelProvider({ id: 'github-copilot', label: 'GitHub Copilot', connectMethod: 'browser-sign-in' });
const AZURE = generateModelProvider({ id: 'azure', label: 'Azure OpenAI', connectMethod: 'browser-sign-in' });
const LIST: ModelProviderList = { providers: [CHATGPT], warning: null };

const CHATGPT_METHODS: ProviderSignInMethod[] = [
  { id: 'chatgpt-token-sharing', type: 'oauth', label: 'Sign in with ChatGPT', form: [] },
  { id: 'key', type: 'key', label: 'API key', form: [] },
  { id: 'headless', type: 'oauth', label: 'Sign in without a browser', form: [] },
];
const COPILOT_METHODS: ProviderSignInMethod[] = [
  {
    id: 'device',
    type: 'oauth',
    label: 'Login with GitHub Copilot',
    form: [
      {
        type: 'string',
        key: 'deploymentType',
        title: 'Select GitHub deployment type',
        required: true,
        options: [
          { label: 'GitHub.com', value: 'github.com', description: 'Public' },
          { label: 'GitHub Enterprise', value: 'enterprise', description: 'Data residency or self-hosted' },
        ],
      },
      {
        type: 'string',
        key: 'enterpriseUrl',
        title: 'Enter your GitHub Enterprise URL or domain',
        placeholder: 'company.ghe.com or https://company.ghe.com',
        required: true,
        when: [{ key: 'deploymentType', op: 'eq', value: 'enterprise' }],
      },
    ],
  },
];
const AZURE_METHODS: ProviderSignInMethod[] = [
  {
    id: 'key',
    type: 'key',
    label: 'API key',
    form: [
      { type: 'string', key: 'resourceName', title: 'Resource name', required: true },
      { type: 'string', key: 'apiVersion', title: 'API version', required: false, options: [{ label: '2024-10-21', value: '2024-10-21' }] },
    ],
  },
];
const PASTE_ATTEMPT: ProviderOAuthAttempt = {
  attemptId: 'con_1',
  providerId: 'openai',
  url: 'https://auth.example.test/openai/chatgpt-token-sharing',
  instructions: 'Complete authorization in your browser. This window will close automatically.',
  mode: 'auto',
  paste: true,
  expiresAt: 0,
};
const CODE_ATTEMPT: ProviderOAuthAttempt = {
  attemptId: 'con_2',
  providerId: 'openai',
  url: 'urn:ietf:wg:oauth:2.0:oob',
  instructions: '',
  mode: 'code',
  paste: false,
  expiresAt: 0,
};
const DEVICE_ATTEMPT: ProviderOAuthAttempt = {
  attemptId: 'con_3',
  providerId: 'github-copilot',
  url: 'https://acme.ghe.com/login/device',
  instructions: 'Enter code: DEMO-1234',
  mode: 'auto',
  paste: false,
  expiresAt: 0,
};

interface OldButton {
  readonly label: string;
  readonly variant?: 'primary' | 'quiet';
  readonly isSmall?: boolean;
  readonly isSubmit?: boolean;
  readonly isDisabled?: boolean;
}

interface OldStep {
  // What the step shows above its buttons, or the fields of the form of a method, which holds its buttons.
  readonly content?: readonly HTMLElement[];
  readonly fields?: readonly HTMLElement[];
  readonly buttons: readonly OldButton[];
  // What the alert under the step says; hidden and empty when undefined.
  readonly error?: string;
}

function element(tag: string, attributes: Record<string, string> = {}, ...children: Array<Node | string | null>): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.append(...children.filter((child): child is Node | string => child !== null && child !== ''));
  return created;
}

function flag(name: string, isSet: boolean | undefined): Record<string, string> {
  return isSet ? { [name]: '' } : {};
}

// The markup of the old sign-in dialog (settings/provider-sign-in-modal.ts, deleted when the dialogs moved to Vue),
// written from the old code and checked against the old dialog drawn in each state of a capture, in English and
// French: a dialog named by a copy of its title, each step drawn with its buttons, then the alert under the step.
function describeOldStates(language: Language) {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  const button = ({ label, variant, isSmall, isSubmit, isDisabled }: OldButton) =>
    element(
      'button',
      {
        class: ['button', variant && `button-${variant}`, isSmall && 'button-small'].filter(Boolean).join(' '),
        type: isSubmit ? 'submit' : 'button',
        ...flag('disabled', isDisabled),
      },
      label,
    );
  const dialog = (provider: string, { content = [], fields, buttons, error }: OldStep) => {
    const title = t('settings.providers.signInTitle', { provider });
    const footer = element('div', { class: 'dialog-footer' }, ...buttons.map(button));
    const step = fields
      ? element(
          'div',
          { class: 'provider-signin-step' },
          element('form', { class: 'provider-signin-step' }, element('div', { class: 'provider-signin-fields' }, ...fields), footer),
        )
      : element('div', { class: 'provider-signin-step' }, ...content, footer);
    const alert =
      error === undefined
        ? element('p', { class: 'form-error', role: 'alert', hidden: '' })
        : element('p', { class: 'form-error', role: 'alert' }, error);
    return element(
      'dialog',
      { class: 'dialog dialog-narrow', 'aria-label': title, open: '' },
      element('div', { class: 'dialog-form' }, element('h2', { class: 'dialog-title' }, title), step, alert),
    );
  };
  const field = (id: string, label: string, control: HTMLElement, isHidden = false) =>
    element('div', { class: 'field', ...flag('hidden', isHidden) }, element('label', { class: 'field-label', for: id }, label), control);
  const input = (id: string, { mono = false, type = 'text', placeholder = '', isRequired = true, isDisabled = false } = {}) =>
    element('input', {
      id,
      class: mono ? 'input mono' : 'input',
      type,
      autocomplete: 'off',
      spellcheck: 'false',
      ...flag('required', isRequired),
      placeholder,
      ...flag('disabled', isDisabled),
    });
  const select = (id: string, options: ReadonlyArray<[string, string]>) =>
    element('select', { id, class: 'input' }, ...options.map(([value, label]) => element('option', { value }, label)));
  const keyField = () =>
    field(
      'provider-signin-api-key',
      t('settings.providers.apiKeyLabel'),
      input('provider-signin-api-key', { mono: true, type: 'password', placeholder: t('settings.providers.apiKeyPlaceholder') }),
    );
  const status = (message: string) => element('p', { class: 'muted', role: 'status' }, message);
  const hint = (message: string) => element('p', { class: 'field-hint' }, message);
  const codeForm = (isSending = false) =>
    element(
      'form',
      { class: 'provider-signin-fields' },
      element(
        'div',
        { class: 'field' },
        element('label', { class: 'field-label', for: 'provider-oauth-code' }, t('settings.providers.authCodeLabel')),
        element(
          'div',
          { class: 'input-row' },
          input('provider-oauth-code', { mono: true, placeholder: t('settings.providers.authCodePlaceholder') }),
          button({ label: t('settings.providers.completeSignIn'), variant: 'primary', isSubmit: true, isDisabled: isSending }),
        ),
      ),
    );
  const deviceCode = (isCopied: boolean) =>
    element(
      'div',
      { class: 'provider-device-code' },
      element('code', { class: 'mono' }, 'DEMO-1234'),
      button({ label: t(isCopied ? 'settings.providers.codeCopied' : 'settings.providers.copyCode'), variant: 'quiet', isSmall: true }),
    );
  const copilotFields = (isEnterprise: boolean) => [
    field(
      'provider-signin-field-deploymentType',
      'Select GitHub deployment type',
      select('provider-signin-field-deploymentType', [
        ['github.com', 'GitHub.com — Public'],
        ['enterprise', 'GitHub Enterprise — Data residency or self-hosted'],
      ]),
    ),
    field(
      'provider-signin-field-enterpriseUrl',
      'Enter your GitHub Enterprise URL or domain',
      input('provider-signin-field-enterpriseUrl', {
        placeholder: 'company.ghe.com or https://company.ghe.com',
        isDisabled: !isEnterprise,
      }),
      !isEnterprise,
    ),
  ];
  const cancel = { label: t('common.cancel'), variant: 'quiet' } as const;
  const tryAgain = { label: t('settings.providers.tryAgain'), variant: 'primary' } as const;
  const openPage = { label: t('settings.providers.openSignInPage') };
  const saveKey = (isDisabled = false) =>
    ({ label: t('settings.providers.saveKey'), variant: 'primary', isSubmit: true, isDisabled }) as const;
  const continueButton = { label: t('settings.providers.continue'), variant: 'primary', isSubmit: true } as const;
  const reading = () =>
    dialog('ChatGPT', { content: [status(t('settings.providers.loadingSignIn', { provider: 'ChatGPT' }))], buttons: [cancel] });
  const picker = () =>
    dialog('ChatGPT', {
      content: [
        hint(t('settings.providers.chooseSignInMethod', { provider: 'ChatGPT' })),
        element(
          'div',
          { class: 'provider-signin-methods' },
          button({ label: 'Sign in with ChatGPT', variant: 'primary' }),
          button({ label: 'API key' }),
          button({ label: 'Sign in without a browser' }),
        ),
      ],
      buttons: [cancel],
    });
  const waiting = (provider: string) =>
    dialog(provider, { content: [status(t('settings.providers.waitingForBrowser'))], buttons: [cancel] });
  const paste = (error?: string, isSending = false) =>
    dialog('ChatGPT', {
      content: [hint(PASTE_ATTEMPT.instructions), status(t('settings.providers.waitingForBrowser')), codeForm(isSending)],
      buttons: [cancel, openPage],
      error,
    });
  const device = (isCopied: boolean, error?: string) =>
    dialog('GitHub Copilot', {
      content: [hint('Enter code: DEMO-1234'), deviceCode(isCopied), status(t('settings.providers.waitingForBrowser'))],
      buttons: [cancel, openPage],
      error,
    });
  return {
    t,
    states: {
      loading: reading,
      loadFailed: () => dialog('ChatGPT', { buttons: [cancel, tryAgain], error: 'OpenCode did not answer.' }),
      loadingAgain: reading,
      picker,
      keyForm: () => dialog('ChatGPT', { fields: [keyField()], buttons: [cancel, saveKey()] }),
      keySaving: () => dialog('ChatGPT', { fields: [keyField()], buttons: [cancel, saveKey(true)] }),
      keyRefused: () => dialog('ChatGPT', { fields: [keyField()], buttons: [cancel, saveKey()], error: t('errors.providers.invalidKey') }),
      pickerAgain: picker,
      waiting: () => waiting('ChatGPT'),
      startFailed: () => dialog('ChatGPT', { buttons: [cancel, tryAgain], error: 'OpenCode could not start the sign-in.' }),
      progressPaste: () => paste(),
      codeCompleting: () => paste(undefined, true),
      codeFailed: () => paste('The code is not valid.'),
      expired: () => dialog('ChatGPT', { buttons: [cancel, tryAgain], error: t('settings.providers.signInExpired') }),
      progressCode: () =>
        dialog('ChatGPT', { content: [status(t('settings.providers.waitingForBrowser')), codeForm()], buttons: [cancel] }),
      copilotForm: () => dialog('GitHub Copilot', { fields: copilotFields(false), buttons: [cancel, continueButton] }),
      copilotEnterprise: () => dialog('GitHub Copilot', { fields: copilotFields(true), buttons: [cancel, continueButton] }),
      missingField: () =>
        dialog('GitHub Copilot', {
          fields: copilotFields(true),
          buttons: [cancel, continueButton],
          error: t('errors.providers.missingField', { field: 'Enter your GitHub Enterprise URL or domain' }),
        }),
      copilotWaiting: () => waiting('GitHub Copilot'),
      deviceCode: () => device(false),
      copied: () => device(true),
      openPageFailed: () => device(true, 'No browser opens this page.'),
      pollFailed: () => dialog('GitHub Copilot', { buttons: [cancel, tryAgain], error: 'GitHub refused the device code.' }),
      copilotFormAgain: () => dialog('GitHub Copilot', { fields: copilotFields(true), buttons: [cancel, continueButton] }),
      keyWithFields: () =>
        dialog('Azure OpenAI', {
          fields: [
            field('provider-signin-field-resourceName', 'Resource name', input('provider-signin-field-resourceName')),
            field(
              'provider-signin-field-apiVersion',
              'API version',
              select('provider-signin-field-apiVersion', [['2024-10-21', '2024-10-21']]),
            ),
            keyField(),
          ],
          buttons: [cancel, saveKey()],
        }),
      noMethods: () =>
        dialog('ChatGPT', {
          buttons: [{ label: t('common.close'), variant: 'quiet' }],
          error: t('settings.providers.noSignInMethods', { provider: 'ChatGPT' }),
        }),
      progressOneMethod: () => paste(),
    },
  };
}

type OldStateName = keyof ReturnType<typeof describeOldStates>['states'];

// What the user approved: why a step failed shows above the buttons of the dialog, which follow the step instead of
// closing it; the buttons that send keep the focus while they send, unavailable rather than disabled.
function withApprovedChanges(dialog: HTMLElement): HTMLElement {
  const changed = dialog.cloneNode(true) as HTMLElement;
  const form = changed.firstElementChild as HTMLElement;
  const step = form.querySelector(':scope > .provider-signin-step');
  const alert = form.querySelector(':scope > p.form-error');
  const footer = form.querySelector('.dialog-footer');
  if (!step || !alert || !footer) throw new Error('Not the old sign-in dialog.');
  const inner = step.querySelector(':scope > form.provider-signin-step');
  let root = form;
  if (inner) {
    inner.replaceWith(...[...inner.childNodes].filter((child) => child !== footer));
    root = element('form', { class: 'dialog-form' }, ...form.childNodes);
    form.replaceWith(root);
  }
  footer.remove();
  if (step.childNodes.length === 0) step.remove();
  root.append(alert, footer);
  for (const button of changed.querySelectorAll('button[type="submit"][disabled]')) {
    button.removeAttribute('disabled');
    button.setAttribute('aria-disabled', 'true');
  }
  return changed;
}

// What no one sees: the dialog is named by its title, not by a copy; each field of BaseField holds a hidden error line
// after its control; the select has the class of a select, whose rule is that of an input.
function withInvisibleChanges(dialog: HTMLElement): HTMLElement {
  const changed = dialog.cloneNode(true) as HTMLElement;
  changed.removeAttribute('aria-label');
  changed.setAttribute('aria-labelledby', 'title');
  changed.querySelector('h2')?.setAttribute('id', 'title');
  for (const field of changed.querySelectorAll('.field'))
    field.append(element('p', { id: 'error', class: 'form-error', role: 'alert', hidden: '' }));
  for (const select of changed.querySelectorAll('select.input')) select.setAttribute('class', 'select');
  return changed;
}

// The ids of the old dialog were fixed, those of Vue are generated: the tests by name check that each names what it
// should. Vue writes the classes a component is given after or before its own: the order changes nothing.
function describeDialog(dialog: Element): Markup | null {
  const merged = dialog.cloneNode(true);
  merged.normalize();
  return describeMarkup(merged, (name, value) => {
    if (name === 'id' || name === 'for' || name === 'aria-labelledby' || name === 'aria-describedby') return '(id)';
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

// What has the focus: a field by its label, a button by its text, or the page.
function describeFocus(): string {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !focused.isConnected || focused === document.body) return '(page)';
  if (focused instanceof HTMLInputElement || focused instanceof HTMLSelectElement) {
    return `field ${document.querySelector(`label[for="${focused.id}"]`)?.textContent ?? '?'}`;
  }
  return focused.textContent;
}

beforeEach(() => {
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
});

afterEach(() => {
  document.head.replaceChildren();
});

async function settle(milliseconds = 0): Promise<void> {
  for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  if (milliseconds > 0) await new Promise((resolve) => setTimeout(resolve, milliseconds));
  for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

function setUpSignIns(language: Language) {
  const methods = answerWhenTold<[string], ProviderSignInMethod[]>();
  const connect = answerWhenTold<[string, string, Record<string, string> | undefined], ModelProviderList>();
  const start = answerWhenTold<[string, string, Record<string, string>], ProviderOAuthAttempt>();
  const poll = answerWhenTold<[string], ProviderOAuthStatus>();
  const complete = answerWhenTold<[string, string], ModelProviderList>();
  const openExternal = answerWhenTold<[string], undefined>();
  const devaim = createFakeDevaim({
    fetchProviderSignInMethods: methods.call,
    connectProviderWithApiKey: connect.call,
    startProviderOAuthSignIn: start.call,
    pollProviderOAuthSignIn: poll.call,
    completeProviderOAuthSignIn: complete.call,
    cancelProviderOAuthSignIn: () => Promise.resolve(),
    openExternal: openExternal.call,
  });
  const app = createScreenApp({ devaim, language });
  const opener = element('button', { type: 'button' }, 'Opener');
  document.body.append(opener);
  onTestFinished(() => {
    opener.remove();
  });
  const { t, states } = describeOldStates(language);
  // As Settings → Model providers does: the dialog shows until it reports the provider connected or the user closed it.
  // Chromium reports the close of a dialog the screen stopped drawing once it is gone, too late for it to report
  // anything; happy-dom reports it at once, which the screen ignores.
  const open = async (provider: ModelProvider) => {
    const onConnected = vi.fn();
    const onClose = vi.fn();
    let isShown = true;
    const end = (report: () => void) => {
      if (!isShown) return;
      isShown = false;
      report();
      island.unmount();
    };
    opener.focus();
    const { island } = await app.mountScreen(ProviderSignInView, {
      provider,
      onConnected: () => {
        end(onConnected);
      },
      onClose: () => {
        end(onClose);
      },
    });
    await settle();
    return { onConnected, onClose };
  };
  const dialog = () => screen.getByRole('dialog');
  const click = (name: string) => userEvent.click(within(dialog()).getByRole('button', { name }));
  const field = (name: string) => within(dialog()).getByLabelText<HTMLInputElement & HTMLSelectElement>(name);
  const expectState = (name: OldStateName, focus: string) => {
    expect({ markup: describeDialog(dialog()), focus: describeFocus() }).toEqual({
      markup: describeDialog(withApprovedChanges(withInvisibleChanges(states[name]()))),
      focus,
    });
  };
  return { devaim, t, open, click, field, expectState, methods, connect, start, poll, complete, openExternal };
}

describe.each<Language>(['en', 'fr'])('ProviderSignInView in %s', (language) => {
  it('draws each step of a sign-in with several methods as the old dialog did, with the focus where it gave it', async () => {
    const { devaim, t, open, click, field, expectState, methods, connect, start, poll, complete } = setUpSignIns(language);
    const { onConnected, onClose } = await open(CHATGPT);
    expectState('loading', 'Opener');
    methods.answers[0]?.reject(new Error('OpenCode did not answer.'));
    await settle();
    expectState('loadFailed', t('settings.providers.tryAgain'));
    await click(t('settings.providers.tryAgain'));
    expectState('loadingAgain', '(page)');
    methods.answers[1]?.resolve(CHATGPT_METHODS);
    await settle();
    expectState('picker', 'Sign in with ChatGPT');

    await click('API key');
    expectState('keyForm', `field ${t('settings.providers.apiKeyLabel')}`);
    await userEvent.type(field(t('settings.providers.apiKeyLabel')), '   ');
    await click(t('settings.providers.saveKey'));
    expectState('keySaving', t('settings.providers.saveKey'));
    connect.answers[0]?.reject(new UserFacingError('errors.providers.invalidKey'));
    await settle();
    expectState('keyRefused', t('settings.providers.saveKey'));
    expect(field(t('settings.providers.apiKeyLabel')).value).toBe('   ');
    await click(t('common.cancel'));
    expectState('pickerAgain', 'Sign in with ChatGPT');

    await click('Sign in with ChatGPT');
    expectState('waiting', '(page)');
    start.answers[0]?.reject(new Error('OpenCode could not start the sign-in.'));
    await settle();
    expectState('startFailed', t('settings.providers.tryAgain'));
    await click(t('settings.providers.tryAgain'));
    start.answers[1]?.resolve(PASTE_ATTEMPT);
    await settle();
    expectState('progressPaste', t('settings.providers.openSignInPage'));

    await settle(300);
    poll.answers[0]?.resolve({ status: 'pending' });
    await settle();
    await userEvent.type(field(t('settings.providers.authCodeLabel')), 'code-1');
    await click(t('settings.providers.completeSignIn'));
    expectState('codeCompleting', t('settings.providers.completeSignIn'));
    complete.answers[0]?.reject(new Error('The code is not valid.'));
    await settle();
    expectState('codeFailed', t('settings.providers.completeSignIn'));
    expect(field(t('settings.providers.authCodeLabel')).value).toBe('code-1');
    await settle(300);
    poll.answers.at(-1)?.resolve({ status: 'expired' });
    await settle();
    expectState('expired', t('settings.providers.tryAgain'));

    await click(t('settings.providers.tryAgain'));
    start.answers[2]?.resolve(CODE_ATTEMPT);
    await settle();
    expectState('progressCode', `field ${t('settings.providers.authCodeLabel')}`);
    await userEvent.type(field(t('settings.providers.authCodeLabel')), 'code-2');
    await click(t('settings.providers.completeSignIn'));
    complete.answers[1]?.resolve(LIST);
    await settle();

    expect({
      dialogs: screen.queryAllByRole('dialog').length,
      focus: describeFocus(),
      connected: onConnected.mock.calls.length,
      closed: onClose.mock.calls.length,
      sent: {
        methods: devaim.fetchProviderSignInMethods.mock.calls,
        keys: devaim.connectProviderWithApiKey.mock.calls,
        starts: devaim.startProviderOAuthSignIn.mock.calls,
        codes: devaim.completeProviderOAuthSignIn.mock.calls,
        cancels: devaim.cancelProviderOAuthSignIn.mock.calls,
      },
    }).toEqual({
      dialogs: 0,
      focus: 'Opener',
      connected: 1,
      closed: 0,
      sent: {
        methods: [['openai'], ['openai']],
        keys: [['openai', '   ', {}]],
        starts: [
          ['openai', 'chatgpt-token-sharing', {}],
          ['openai', 'chatgpt-token-sharing', {}],
          ['openai', 'chatgpt-token-sharing', {}],
        ],
        codes: [
          ['con_1', 'code-1'],
          ['con_2', 'code-2'],
        ],
        cancels: [],
      },
    });
  });

  it('draws a method with a form, then its device code, as the old dialog did, and cancels the sign-in on Cancel', async () => {
    const { devaim, t, open, click, field, expectState, methods, start, poll, openExternal } = setUpSignIns(language);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    onTestFinished(() => {
      writeText.mockRestore();
    });
    const { onClose } = await open(COPILOT);
    methods.answers[0]?.resolve(COPILOT_METHODS);
    await settle();
    expectState('copilotForm', 'field Select GitHub deployment type');
    expect(field('Select GitHub deployment type').value).toBe('github.com');
    await userEvent.selectOptions(field('Select GitHub deployment type'), 'enterprise');
    expectState('copilotEnterprise', 'field Select GitHub deployment type');
    await userEvent.type(field('Enter your GitHub Enterprise URL or domain'), '  ');
    await click(t('settings.providers.continue'));
    expectState('missingField', 'field Enter your GitHub Enterprise URL or domain');
    await userEvent.clear(field('Enter your GitHub Enterprise URL or domain'));
    await userEvent.type(field('Enter your GitHub Enterprise URL or domain'), 'acme.ghe.com');
    await click(t('settings.providers.continue'));
    expectState('copilotWaiting', '(page)');

    start.answers[0]?.resolve(DEVICE_ATTEMPT);
    await settle();
    expectState('deviceCode', t('settings.providers.copyCode'));
    await click(t('settings.providers.copyCode'));
    await settle();
    expectState('copied', t('settings.providers.codeCopied'));
    await click(t('settings.providers.openSignInPage'));
    openExternal.answers[0]?.reject(new Error('No browser opens this page.'));
    await settle();
    expectState('openPageFailed', t('settings.providers.openSignInPage'));
    await settle(300);
    poll.answers.at(-1)?.resolve({ status: 'failed', message: 'GitHub refused the device code.' });
    await settle();
    expectState('pollFailed', t('settings.providers.tryAgain'));
    await click(t('settings.providers.tryAgain'));
    expectState('copilotFormAgain', 'field Select GitHub deployment type');
    expect([field('Select GitHub deployment type').value, field('Enter your GitHub Enterprise URL or domain').value]).toEqual([
      'enterprise',
      'acme.ghe.com',
    ]);
    await click(t('common.cancel'));

    expect({
      dialogs: screen.queryAllByRole('dialog').length,
      focus: describeFocus(),
      closed: onClose.mock.calls.length,
      starts: devaim.startProviderOAuthSignIn.mock.calls,
      pages: devaim.openExternal.mock.calls,
      writes: writeText.mock.calls,
    }).toEqual({
      dialogs: 0,
      focus: 'Opener',
      closed: 1,
      starts: [['github-copilot', 'device', { deploymentType: 'enterprise', enterpriseUrl: 'acme.ghe.com' }]],
      pages: [['https://acme.ghe.com/login/device']],
      writes: [['DEMO-1234']],
    });
  });

  it('draws a key method with fields as the old dialog did, and sends their answers with the key', async () => {
    const { devaim, t, open, click, field, expectState, methods, connect } = setUpSignIns(language);
    const { onConnected } = await open(AZURE);
    methods.answers[0]?.resolve(AZURE_METHODS);
    await settle();
    expectState('keyWithFields', 'field Resource name');

    await userEvent.type(field('Resource name'), 'acme');
    await userEvent.type(field(t('settings.providers.apiKeyLabel')), 'sk-azure');
    await click(t('settings.providers.saveKey'));
    connect.answers[0]?.resolve(LIST);
    await settle();

    expect({ connected: onConnected.mock.calls.length, keys: devaim.connectProviderWithApiKey.mock.calls }).toEqual({
      connected: 1,
      keys: [['azure', 'sk-azure', { resourceName: 'acme', apiVersion: '2024-10-21' }]],
    });
  });

  it('says that the provider has no sign-in method as the old dialog did, and closes on Close', async () => {
    const { t, open, click, expectState, methods } = setUpSignIns(language);
    const { onClose } = await open(CHATGPT);
    methods.answers[0]?.resolve([]);
    await settle();
    expectState('noMethods', t('common.close'));

    await click(t('common.close'));

    expect({ closed: onClose.mock.calls.length, focus: describeFocus() }).toEqual({ closed: 1, focus: 'Opener' });
  });

  it('waits for the browser with its only method as the old dialog did, and cancels the sign-in when the browser closes the dialog on Escape', async () => {
    const { devaim, t, open, expectState, methods, start } = setUpSignIns(language);
    const { onClose } = await open(CHATGPT);
    methods.answers[0]?.resolve(CHATGPT_METHODS.slice(0, 1));
    await settle();
    start.answers[0]?.resolve({ ...PASTE_ATTEMPT, attemptId: 'con_4' });
    await settle();
    expectState('progressOneMethod', t('settings.providers.openSignInPage'));

    // happy-dom does not close a dialog on Escape: what Chromium does.
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    await settle();

    expect({ closed: onClose.mock.calls.length, cancels: devaim.cancelProviderOAuthSignIn.mock.calls, focus: describeFocus() }).toEqual({
      closed: 1,
      cancels: [['con_4']],
      focus: 'Opener',
    });
  });
});

describe('ProviderSignInView', () => {
  it('gives the focus to Cancel while it waits for a browser it cannot open again, as the old dialog did', async () => {
    const { t, open, expectState, methods, start } = setUpSignIns('en');
    await open(CHATGPT);
    methods.answers[0]?.resolve(CHATGPT_METHODS.slice(0, 1));
    await settle();
    start.answers[0]?.resolve({ ...PASTE_ATTEMPT, url: 'urn:ietf:wg:oauth:2.0:oob', instructions: '', paste: false });
    await settle();

    expectState('waiting', t('common.cancel'));
  });

  it('sends the code with its own form, whose submit the page does not get', async () => {
    const { devaim, open, field, methods, start } = setUpSignIns('en');
    await open(CHATGPT);
    methods.answers[0]?.resolve(CHATGPT_METHODS.slice(0, 1));
    await settle();
    start.answers[0]?.resolve(PASTE_ATTEMPT);
    await settle();
    await userEvent.type(field('Authorization code or redirect URL'), 'code-1');

    const submitted = new Event('submit', { cancelable: true });
    field('Authorization code or redirect URL').closest('form')?.dispatchEvent(submitted);

    expect({ isPrevented: submitted.defaultPrevented, codes: devaim.completeProviderOAuthSignIn.mock.calls }).toEqual({
      isPrevented: true,
      codes: [['con_1', 'code-1']],
    });
  });

  it('says a failure again, even in the same words, in a new alert that a screen reader announces', async () => {
    const { open, click, field, methods } = setUpSignIns('en');
    await open(COPILOT);
    methods.answers[0]?.resolve(COPILOT_METHODS);
    await settle();
    await userEvent.selectOptions(field('Select GitHub deployment type'), 'enterprise');
    await userEvent.type(field('Enter your GitHub Enterprise URL or domain'), '  ');
    await click('Continue');
    const first = screen.getByRole('alert');

    await click('Continue');

    expect({ text: screen.getByRole('alert').textContent, isNew: screen.getByRole('alert') !== first }).toEqual({
      text: first.textContent,
      isNew: true,
    });
  });

  it('gives the focus to the first field shown, and keeps the fields it hides disabled, choices included, until they show', async () => {
    const { open, field, methods } = setUpSignIns('en');
    const custom: ProviderSignInMethod = {
      id: 'custom',
      type: 'oauth',
      label: 'Custom',
      form: [
        { type: 'string', key: 'endpoint', title: 'Endpoint', required: true, when: [{ key: 'mode', op: 'eq', value: 'custom' }] },
        {
          type: 'string',
          key: 'mode',
          title: 'Mode',
          required: true,
          options: [
            { label: 'Default', value: 'default' },
            { label: 'Custom', value: 'custom' },
          ],
        },
        {
          type: 'string',
          key: 'region',
          title: 'Region',
          required: true,
          options: [{ label: 'Europe', value: 'eu' }],
          when: [{ key: 'mode', op: 'eq', value: 'custom' }],
        },
      ],
    };
    await open(CHATGPT);
    methods.answers[0]?.resolve([custom]);
    await settle();
    const describeFields = () =>
      ['Endpoint', 'Mode', 'Region'].map((name) => ({
        name,
        isDisabled: field(name).disabled,
        isHidden: field(name).closest('.field')?.hasAttribute('hidden'),
      }));
    const shown = { focus: describeFocus(), fields: describeFields() };

    await userEvent.selectOptions(field('Mode'), 'custom');

    expect({ shown, fields: describeFields() }).toEqual({
      shown: {
        focus: 'field Mode',
        fields: [
          { name: 'Endpoint', isDisabled: true, isHidden: true },
          { name: 'Mode', isDisabled: false, isHidden: false },
          { name: 'Region', isDisabled: true, isHidden: true },
        ],
      },
      fields: [
        { name: 'Endpoint', isDisabled: false, isHidden: false },
        { name: 'Mode', isDisabled: false, isHidden: false },
        { name: 'Region', isDisabled: false, isHidden: false },
      ],
    });
  });

  it('has no accessibility violations in its steps', async () => {
    const { open, click, methods } = setUpSignIns('en');
    await open(CHATGPT);
    methods.answers[0]?.resolve(CHATGPT_METHODS);
    await settle();
    const picker = await listAxeViolations(screen.getByRole('dialog'));
    await click('API key');

    expect({ picker, form: await listAxeViolations(screen.getByRole('dialog')) }).toEqual({ picker: [], form: [] });
  });
});
