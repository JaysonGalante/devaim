import { describe, expect, it } from 'vitest';
import type { ClaudeSubscriptionSetup, ModelProvider } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import {
  describeClaudeState,
  describeClaudeSteps,
  describeProviderCard,
  describeProviderSwitch,
  describeVertex,
  isConnectionToFollow,
  isDisconnected,
  listOtherProviders,
  listRunningActions,
  readVertexForm,
  toVertexChanges,
} from './model-providers.ts';

const provider = (overrides: Partial<ModelProvider> & Pick<ModelProvider, 'id' | 'connectMethod'>): ModelProvider => ({
  label: overrides.id,
  company: 'Acme',
  hint: null,
  keyPageUrl: null,
  connection: null,
  canLogOut: false,
  ...overrides,
});

const INSTALLED = { kind: 'install', isDone: true, isActionOffered: false } as const;
const SETUP: ClaudeSubscriptionSetup = {
  state: 'not-connected',
  isConnecting: false,
  connectProblem: null,
  plan: null,
  isSignedInWithoutPlan: false,
  planOverridingVariable: null,
  canDisconnect: false,
  steps: [INSTALLED, { kind: 'sign-in', isDone: false, isActionOffered: true }, { kind: 'connect', isDone: false, isActionOffered: false }],
};

describe('listOtherProviders', () => {
  it('leaves out Vertex AI and the Claude plan, which have cards of their own, and keeps the order of the others', () => {
    const providers = [
      provider({ id: 'openai', connectMethod: 'browser-sign-in' }),
      provider({ id: 'google-vertex', connectMethod: 'google-cloud' }),
      provider({ id: 'openrouter', connectMethod: 'openrouter-sign-in' }),
      provider({ id: 'claude-agent', connectMethod: 'claude-code' }),
      provider({ id: 'anthropic', connectMethod: 'api-key' }),
    ];

    expect(listOtherProviders({ providers, warning: null }).map(({ id }) => id)).toEqual(['openai', 'openrouter', 'anthropic']);
  });
});

describe('listRunningActions', () => {
  it('gives the changes that run for a provider, and not those of the others', () => {
    const running = [
      { providerId: 'openrouter', action: 'openrouter-sign-in' },
      { providerId: 'anthropic', action: 'paste-key' },
      { providerId: 'openrouter', action: 'disconnect' },
    ] as const;

    const actions = ['openrouter', 'anthropic', 'openai'].map((providerId) => listRunningActions(running, providerId));

    expect(actions).toEqual([['openrouter-sign-in', 'disconnect'], ['paste-key'], []]);
  });
});

describe('isDisconnected', () => {
  const chatGpt = provider({ id: 'openai', connectMethod: 'browser-sign-in' });
  const claudeApi = provider({ id: 'anthropic', connectMethod: 'api-key', connection: 'domain.providers.connection.apiKey' });

  it.each([
    { label: 'the provider is signed out, while another one is not', providers: [chatGpt, claudeApi], warning: null, expected: true },
    { label: 'only OpenCode knew the provider, which left', providers: [claudeApi], warning: null, expected: true },
    {
      label: 'the user kept the provider',
      providers: [{ ...chatGpt, connection: 'domain.providers.connection.signedIn', canLogOut: true }, claudeApi],
      warning: null,
      expected: false,
    },
    {
      label: 'its key is gone, and an environment variable still connects it',
      providers: [{ ...chatGpt, connection: 'domain.providers.connection.environmentVariable' }, claudeApi],
      warning: null,
      expected: false,
    },
    {
      label: 'OpenCode did not list its sign-ins',
      providers: [chatGpt, claudeApi],
      warning: text('settings.providers.accountsWarning', { error: 'timeout' }),
      expected: false,
    },
  ] as const)('is $expected when $label', ({ providers, warning, expected }) => {
    expect(isDisconnected({ providers: [...providers], warning }, 'openai')).toBe(expected);
  });
});

describe('describeProviderSwitch', () => {
  it.each([
    { label: 'on, saved', turnedOff: [], switching: [], state: { isOn: true, shownIsOn: true, isSaving: false } },
    { label: 'off, saved', turnedOff: ['openai'], switching: [], state: { isOn: false, shownIsOn: false, isSaving: false } },
    { label: 'turned off, saving', turnedOff: [], switching: [['openai', false]], state: { isOn: true, shownIsOn: false, isSaving: true } },
    // The settings are written before the save ends: the card stays as before the change until then.
    {
      label: 'turned off, saving, written',
      turnedOff: ['openai'],
      switching: [['openai', false]],
      state: { isOn: true, shownIsOn: false, isSaving: true },
    },
    {
      label: 'turned on, saving',
      turnedOff: ['openai'],
      switching: [['openai', true]],
      state: { isOn: false, shownIsOn: true, isSaving: true },
    },
    {
      label: 'another one saving',
      turnedOff: [],
      switching: [['anthropic', false]],
      state: { isOn: true, shownIsOn: true, isSaving: false },
    },
  ] as const)('shows a provider $label', ({ turnedOff, switching, state }) => {
    expect(describeProviderSwitch('openai', turnedOff, new Map(switching))).toEqual(state);
  });
});

describe('describeProviderCard', () => {
  it.each([
    {
      label: 'signed in to in the browser',
      provider: provider({
        id: 'openai',
        connectMethod: 'browser-sign-in',
        connection: 'domain.providers.connection.signedIn',
        canLogOut: true,
      }),
      buttons: [
        {
          action: 'sign-in',
          label: text('settings.providers.signInAgain'),
          name: text('settings.providers.signInAgainLabel', { provider: 'openai' }),
          isQuiet: false,
        },
        {
          action: 'disconnect',
          label: text('settings.providers.disconnect'),
          name: text('settings.providers.disconnectLabel', { provider: 'openai' }),
          isQuiet: true,
        },
      ],
    },
    {
      label: 'not signed in to in the browser',
      provider: provider({ id: 'github-copilot', connectMethod: 'browser-sign-in' }),
      buttons: [
        {
          action: 'sign-in',
          label: text('settings.providers.signIn'),
          name: text('settings.providers.signInLabel', { provider: 'github-copilot' }),
          isQuiet: false,
        },
      ],
    },
    {
      label: 'OpenRouter, not signed in',
      provider: provider({ id: 'openrouter', connectMethod: 'openrouter-sign-in' }),
      buttons: [
        {
          action: 'openrouter-sign-in',
          label: text('settings.providers.signInWithOpenRouter'),
          name: text('settings.providers.signInWithOpenRouter'),
          isQuiet: false,
        },
      ],
    },
    {
      label: 'OpenRouter, signed in',
      provider: provider({ id: 'openrouter', connectMethod: 'openrouter-sign-in', connection: 'domain.providers.connection.apiKey' }),
      buttons: [
        {
          action: 'openrouter-sign-in',
          label: text('settings.providers.signInAgain'),
          name: text('settings.providers.signInAgainLabel', { provider: 'openrouter' }),
          isQuiet: false,
        },
      ],
    },
    {
      label: 'OpenRouter, signed in, while a new sign-in waits for the browser',
      provider: provider({ id: 'openrouter', connectMethod: 'openrouter-sign-in', connection: 'domain.providers.connection.apiKey' }),
      isWaitingForBrowser: true,
      buttons: [
        {
          action: 'openrouter-sign-in',
          label: text('settings.providers.waitingForBrowser'),
          name: text('settings.providers.waitingForBrowserLabel', { provider: 'openrouter' }),
          isQuiet: false,
        },
      ],
    },
    {
      label: 'with a key and a page to get one',
      provider: provider({
        id: 'anthropic',
        connectMethod: 'api-key',
        keyPageUrl: 'https://console.anthropic.com/settings/keys',
        connection: 'domain.providers.connection.apiKey',
        canLogOut: true,
      }),
      buttons: [
        {
          action: 'enter-key',
          label: text('settings.providers.enterKey'),
          name: text('settings.providers.enterKeyLabel', { provider: 'anthropic' }),
          isQuiet: false,
        },
        {
          action: 'get-key',
          label: text('settings.providers.getKey'),
          name: text('settings.providers.getKeyLabel', { provider: 'anthropic' }),
          isQuiet: true,
        },
        {
          action: 'paste-key',
          label: text('settings.providers.pasteKey'),
          name: text('settings.providers.pasteKeyLabel', { provider: 'anthropic' }),
          isQuiet: true,
        },
        {
          action: 'disconnect',
          label: text('settings.providers.disconnect'),
          name: text('settings.providers.disconnectLabel', { provider: 'anthropic' }),
          isQuiet: true,
        },
      ],
    },
    {
      label: 'with a key and no page to get one',
      provider: provider({ id: 'mistral', connectMethod: 'api-key' }),
      buttons: [
        {
          action: 'enter-key',
          label: text('settings.providers.enterKey'),
          name: text('settings.providers.enterKeyLabel', { provider: 'mistral' }),
          isQuiet: false,
        },
        {
          action: 'paste-key',
          label: text('settings.providers.pasteKey'),
          name: text('settings.providers.pasteKeyLabel', { provider: 'mistral' }),
          isQuiet: true,
        },
      ],
    },
    {
      label: 'of Vertex AI, which its own card connects',
      provider: provider({ id: 'google-vertex', connectMethod: 'google-cloud', canLogOut: true }),
      buttons: [
        {
          action: 'disconnect',
          label: text('settings.providers.disconnect'),
          name: text('settings.providers.disconnectLabel', { provider: 'google-vertex' }),
          isQuiet: true,
        },
      ],
    },
    {
      label: 'of the Claude plan, which its own card connects',
      provider: provider({ id: 'claude-agent', connectMethod: 'claude-code' }),
      buttons: [],
    },
  ])('offers the buttons of a provider $label', ({ provider: shown, isWaitingForBrowser = false, buttons }) => {
    expect(describeProviderCard(shown, isWaitingForBrowser).buttons).toEqual(buttons);
  });

  it.each([
    {
      label: 'connected',
      connection: 'domain.providers.connection.environmentVariable',
      pill: { label: text('domain.providers.connection.environmentVariable'), tone: 'success' },
    },
    { label: 'not connected', connection: null, pill: { label: text('common.notConnected'), tone: 'neutral' } },
  ] as const)('shows how a provider is connected: $label', ({ connection, pill }) => {
    expect(describeProviderCard(provider({ id: 'google', connectMethod: 'api-key', connection }), false).connection).toEqual(pill);
  });

  it.each([
    { label: 'another name', company: 'OpenAI', shown: 'OpenAI' },
    { label: 'the name of the provider', company: 'ChatGPT', shown: null },
    { label: 'no name', company: '', shown: null },
  ])('shows the company when it has $label', ({ company, shown }) => {
    expect(
      describeProviderCard(provider({ id: 'openai', label: 'ChatGPT', connectMethod: 'browser-sign-in', company }), false).company,
    ).toBe(shown);
  });
});

describe('describeVertex', () => {
  it.each([
    {
      label: 'signed in with a project',
      status: { isGcloudInstalled: true, isSignedIn: true, projectId: 'acme-ai', location: 'us-east5' },
      isOn: false,
      card: {
        pill: { label: text('common.connected'), tone: 'success' },
        isInstalled: true,
        isSignedIn: true,
        hasProject: true,
        signIn: {
          label: text('settings.providers.signInAgain'),
          name: text('settings.providers.signInAgainLabel', { provider: 'Vertex AI' }),
        },
      },
    },
    {
      label: 'signed in without a project, on',
      status: { isGcloudInstalled: true, isSignedIn: true, projectId: '', location: 'us-east5' },
      isOn: true,
      card: {
        pill: { label: text('settings.providers.recommended'), tone: 'accent' },
        isInstalled: true,
        isSignedIn: true,
        hasProject: false,
        signIn: {
          label: text('settings.providers.signInAgain'),
          name: text('settings.providers.signInAgainLabel', { provider: 'Vertex AI' }),
        },
      },
    },
    {
      label: 'with a project but signed out, off',
      status: { isGcloudInstalled: true, isSignedIn: false, projectId: 'acme-ai', location: 'us-east5' },
      isOn: false,
      card: {
        pill: null,
        isInstalled: true,
        isSignedIn: false,
        hasProject: true,
        signIn: {
          label: text('settings.providers.signInWithGoogle'),
          name: text('settings.providers.signInWithGoogleLabel', { provider: 'Vertex AI' }),
        },
      },
    },
    {
      label: 'without the Google Cloud CLI',
      status: { isGcloudInstalled: false, isSignedIn: false, projectId: '', location: 'us-east5' },
      isOn: true,
      card: {
        pill: { label: text('settings.providers.recommended'), tone: 'accent' },
        isInstalled: false,
        isSignedIn: false,
        hasProject: false,
        signIn: null,
      },
    },
  ] as const)('describes Vertex AI $label', ({ status, isOn, card }) => {
    expect(describeVertex(status, isOn)).toEqual(card);
  });
});

describe('the form of Vertex AI', () => {
  it('shows the project and the region the settings hold, and saves them trimmed', () => {
    const form = readVertexForm(generateSettings({ vertexProjectId: 'acme-ai', vertexLocation: 'europe-west4' }));

    expect({ form, changes: toVertexChanges({ projectId: '  acme-ai-platform ', location: ' us-east5\t' }) }).toEqual({
      form: { projectId: 'acme-ai', location: 'europe-west4' },
      changes: { vertexProjectId: 'acme-ai-platform', vertexLocation: 'us-east5' },
    });
  });
});

describe('describeClaudeState', () => {
  it.each([
    { state: 'connected', pill: { label: text('common.connected'), tone: 'success' } },
    { state: 'signed-out', pill: { label: text('settings.claudeSubscription.signedOut'), tone: 'warning' } },
    { state: 'not-connected', pill: { label: text('common.notConnected'), tone: 'neutral' } },
  ] as const)('shows the Claude plan $state', ({ state, pill }) => {
    expect(describeClaudeState(state)).toEqual(pill);
  });
});

describe('isConnectionToFollow', () => {
  it.each([
    { label: 'a connection the main process runs, while Connect is offered', isConnecting: true, isOffered: true, isFollowed: true },
    { label: 'a connection the main process runs, while Connect is not offered', isConnecting: true, isOffered: false, isFollowed: false },
    { label: 'no connection, while Connect is offered', isConnecting: false, isOffered: true, isFollowed: false },
  ])('follows $label: $isFollowed', ({ isConnecting, isOffered, isFollowed }) => {
    const steps = [
      INSTALLED,
      { kind: 'sign-in', isDone: true, isActionOffered: false },
      { kind: 'connect', isDone: false, isActionOffered: isOffered },
    ] as const;

    expect(isConnectionToFollow({ ...SETUP, isConnecting, steps: [...steps] })).toBe(isFollowed);
  });
});

describe('describeClaudeSteps', () => {
  it('names each step, and offers the button of the steps the main process offers', () => {
    expect(
      describeClaudeSteps({
        ...SETUP,
        steps: [
          { kind: 'install', isDone: false, isActionOffered: true },
          { kind: 'sign-in', isDone: false, isActionOffered: false },
          { kind: 'connect', isDone: true, isActionOffered: true },
        ],
      }),
    ).toEqual([
      { kind: 'install', title: text('settings.claudeSubscription.installStep'), isDone: false, note: null, button: 'install' },
      { kind: 'sign-in', title: text('settings.claudeSubscription.signInStep'), isDone: false, note: null, button: null },
      { kind: 'connect', title: text('settings.claudeSubscription.connectStep'), isDone: true, note: null, button: 'connect' },
    ]);
  });

  it('shows the plan once signed in to Claude Code with one, in place of the button', () => {
    const [, signIn] = describeClaudeSteps({
      ...SETUP,
      plan: 'max',
      steps: [INSTALLED, { kind: 'sign-in', isDone: true, isActionOffered: true }],
    });

    expect(signIn).toEqual({
      kind: 'sign-in',
      title: text('settings.claudeSubscription.signInStep'),
      isDone: true,
      note: text('settings.claudeSubscription.plan', { plan: 'Max' }),
      button: null,
    });
  });

  it('says that Claude Code is signed in without a plan, and offers to sign in again, even when the step offers nothing', () => {
    const [, signIn] = describeClaudeSteps({
      ...SETUP,
      isSignedInWithoutPlan: true,
      steps: [INSTALLED, { kind: 'sign-in', isDone: false, isActionOffered: false }],
    });

    expect(signIn).toEqual({
      kind: 'sign-in',
      title: text('settings.claudeSubscription.signInStep'),
      isDone: false,
      note: text('settings.claudeSubscription.noPlan'),
      button: 'sign-in',
    });
  });

  it('shows no plan while the sign-in is not done, and offers to sign in', () => {
    const [, signIn] = describeClaudeSteps({
      ...SETUP,
      plan: 'max',
      steps: [INSTALLED, { kind: 'sign-in', isDone: false, isActionOffered: true }],
    });

    expect(signIn).toEqual({
      kind: 'sign-in',
      title: text('settings.claudeSubscription.signInStep'),
      isDone: false,
      note: null,
      button: 'sign-in',
    });
  });

  it('offers to sign in when the sign-in is done but Claude Code has no plan to show', () => {
    const [, signIn] = describeClaudeSteps({
      ...SETUP,
      plan: null,
      steps: [INSTALLED, { kind: 'sign-in', isDone: true, isActionOffered: true }],
    });

    expect(signIn?.button).toBe('sign-in');
  });
});
