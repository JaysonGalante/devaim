import { describe, expect, it, vi } from 'vitest';
import { settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import type { ModelProviderList, Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelProvider, generateVertexStatus } from '#test-support/generators/model-providers.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { modelProvidersQuery } from './queries.ts';
import { useModelProviders } from './use-model-providers.ts';

const SETTINGS = generateSettings({ disabledProviderIds: ['mistral'], vertexProjectId: '', vertexLocation: 'us-east5' });
const CHATGPT = generateModelProvider({
  id: 'openai',
  label: 'ChatGPT',
  connectMethod: 'browser-sign-in',
  connection: 'domain.providers.connection.signedIn',
  canLogOut: true,
});
const CLAUDE_API = generateModelProvider({
  id: 'anthropic',
  label: 'Claude API',
  keyPageUrl: 'https://console.anthropic.com/settings/keys',
});
const LIST: ModelProviderList = { providers: [CHATGPT, CLAUDE_API], warning: null };
const SIGNED_OUT: ModelProviderList = { providers: [{ ...CHATGPT, connection: null, canLogOut: false }, CLAUDE_API], warning: null };
const VERTEX = generateVertexStatus();

function createProvidersApp(calls: Partial<Parameters<typeof createFakeDevaim>[0]> = {}): ScreenApp {
  const app = createScreenApp({
    devaim: createFakeDevaim({
      fetchVertexStatus: () => Promise.resolve(VERTEX),
      listModelProviders: () => Promise.resolve(LIST),
      ...calls,
    }),
  });
  writeSettings(app.data.queryClient, SETTINGS);
  return app;
}

async function mountProviders(app: ScreenApp, onModelsChange = vi.fn()) {
  const providers = await app.mountComposable(() => useModelProviders({ onModelsChange }));
  await vi.waitFor(() => {
    expect(providers.vertex.value && providers.providers.value).toBeTruthy();
  });
  return { providers, onModelsChange };
}

function readCachedSettings(app: ScreenApp): Settings | undefined {
  return app.data.queryClient.getQueryData(settingsQuery(app.data.settings).queryKey);
}

function readCachedProviders(app: ScreenApp): ModelProviderList | undefined {
  return app.data.queryClient.getQueryData(modelProvidersQuery(app.data.agents).queryKey);
}

function countReads(devaim: FakeDevaim) {
  return { vertex: devaim.fetchVertexStatus.mock.calls.length, providers: devaim.listModelProviders.mock.calls.length };
}

describe('useModelProviders', () => {
  it('gives Vertex AI, the providers, and the providers the settings turn off, read once', async () => {
    const app = createProvidersApp();

    const { providers } = await mountProviders(app);

    expect({
      vertex: providers.vertex.value,
      providers: providers.providers.value,
      turnedOff: providers.turnedOff.value,
      errors: providers.errors.value,
      reads: { ...countReads(app.devaim), settings: app.devaim.fetchSettings.mock.calls.length },
    }).toEqual({
      vertex: VERTEX,
      providers: LIST,
      turnedOff: ['mistral'],
      errors: { vertex: null, claude: null, others: null },
      reads: { vertex: 1, providers: 1, settings: 0 },
    });
  });

  it('gives why the last read failed, and the data of the read before', async () => {
    const failure = new Error('opencode crashed');
    const listModelProviders = vi.fn().mockResolvedValueOnce(LIST).mockRejectedValue(failure);
    const fetchVertexStatus = vi.fn().mockResolvedValueOnce(VERTEX).mockRejectedValue(failure);
    const app = createProvidersApp({ listModelProviders, fetchVertexStatus });
    const { providers } = await mountProviders(app);

    providers.readAgain();

    await vi.waitFor(() => {
      expect(providers.providersReadError.value && providers.vertexReadError.value).toBe(failure);
    });
    expect({ providers: providers.providers.value, vertex: providers.vertex.value }).toEqual({ providers: LIST, vertex: VERTEX });
  });

  it('reads Vertex AI and the providers again when asked, as each show does', async () => {
    const listModelProviders = vi.fn().mockResolvedValueOnce(LIST).mockResolvedValue(SIGNED_OUT);
    const app = createProvidersApp({ listModelProviders });
    const { providers } = await mountProviders(app);

    providers.readAgain();

    await vi.waitFor(() => {
      expect(providers.providers.value).toEqual(SIGNED_OUT);
    });
    expect(countReads(app.devaim)).toEqual({ vertex: 2, providers: 2 });
  });

  describe('the switch of a provider', () => {
    it('saves it, keeps the provider as before while it saves, then follows the settings and tells the models changed', async () => {
      const { call, answers } = answerWhenTold<[string, boolean], Settings>();
      const app = createProvidersApp({ setProviderEnabled: call, listModels: () => new Promise(() => undefined) });
      const { providers, onModelsChange } = await mountProviders(app);

      const saved = providers.setEnabled('openai', false);
      await vi.waitFor(() => {
        expect(answers).toHaveLength(1);
      });
      const whileSaved = { switching: [...providers.switching.value], models: onModelsChange.mock.calls.length };
      answers[0]?.resolve({ ...SETTINGS, disabledProviderIds: ['mistral', 'openai'] });
      await saved;

      expect({
        whileSaved,
        switching: [...providers.switching.value],
        turnedOff: providers.turnedOff.value,
        models: onModelsChange.mock.calls.length,
      }).toEqual({
        whileSaved: { switching: [['openai', false]], models: 0 },
        switching: [],
        turnedOff: ['mistral', 'openai'],
        models: 1,
      });
    });

    it('ignores a second change of a switch while its first change is saved, but not the change of another switch', async () => {
      const { call, answers } = answerWhenTold<[string, boolean], Settings>();
      const app = createProvidersApp({ setProviderEnabled: call });
      const { providers } = await mountProviders(app);

      void providers.setEnabled('openai', false);
      await providers.setEnabled('openai', true);
      void providers.setEnabled('anthropic', false);

      await vi.waitFor(() => {
        expect(answers).toHaveLength(2);
      });
      expect({ calls: app.devaim.setProviderEnabled.mock.calls }).toEqual({
        calls: [
          ['openai', false],
          ['anthropic', false],
        ],
      });
    });

    it.each([
      { providerId: 'google-vertex', area: 'vertex' },
      { providerId: 'claude-agent', area: 'claude' },
      { providerId: 'openai', area: 'others' },
    ] as const)('says why the switch of $providerId was not saved in the $area area, and in no other', async ({ providerId, area }) => {
      const failure = new UserFacingError('errors.settings.keychainUnavailable');
      const app = createProvidersApp({ setProviderEnabled: () => Promise.reject(failure), fetchSettings: () => Promise.resolve(SETTINGS) });
      const { providers, onModelsChange } = await mountProviders(app);

      await providers.setEnabled(providerId, false);

      expect({
        errors: providers.errors.value,
        failures: providers.failures.value,
        switching: providers.switching.value.size,
        cached: readCachedSettings(app)?.disabledProviderIds,
        models: onModelsChange.mock.calls.length,
      }).toEqual({
        errors: { vertex: null, claude: null, others: null, [area]: failure },
        failures: { vertex: 0, claude: 0, others: 0, [area]: 1 },
        switching: 0,
        cached: ['mistral'],
        models: 0,
      });
    });

    type Starter = (providers: ReturnType<typeof useModelProviders>) => void;
    it.each<{ starter: string; start: Starter; area: 'vertex' | 'claude' | 'others' }>([
      { starter: 'the switch of Vertex AI', start: (providers) => void providers.setEnabled('google-vertex', true), area: 'vertex' },
      {
        starter: 'a save of Vertex AI',
        start: (providers) => {
          providers.saveVertex();
        },
        area: 'vertex',
      },
      { starter: 'the switch of the Claude plan', start: (providers) => void providers.setEnabled('claude-agent', true), area: 'claude' },
      { starter: 'the switch of another provider', start: (providers) => void providers.setEnabled('anthropic', false), area: 'others' },
      { starter: 'a change of another provider', start: (providers) => void providers.pasteKey('anthropic'), area: 'others' },
      {
        starter: 'a sign-in in a dialog',
        start: (providers) => {
          providers.forgetOthersError();
        },
        area: 'others',
      },
    ])('forgets why its own area failed, and only that, as $starter starts', async ({ start, area }) => {
      const failure = new Error('EACCES');
      const toggle = answerWhenTold<[string, boolean], Settings>();
      const app = createProvidersApp({
        setProviderEnabled: toggle.call,
        saveProviderKeyFromClipboard: vi
          .fn()
          .mockRejectedValueOnce(failure)
          .mockImplementation(() => new Promise(() => undefined)),
        updateSettings: () => new Promise(() => undefined),
        fetchSettings: () => Promise.resolve(SETTINGS),
      });
      const { providers } = await mountProviders(app);
      void providers.setEnabled('google-vertex', false);
      void providers.setEnabled('claude-agent', false);
      await vi.waitFor(() => {
        expect(toggle.answers).toHaveLength(2);
      });
      toggle.answers[0]?.reject(failure);
      toggle.answers[1]?.reject(failure);
      await providers.pasteKey('anthropic');
      await vi.waitFor(() => {
        expect(providers.switching.value.size).toBe(0);
      });
      const before = providers.errors.value;

      start(providers);

      expect({ before, after: providers.errors.value }).toEqual({
        before: { vertex: failure, claude: failure, others: failure },
        after: { vertex: failure, claude: failure, others: failure, [area]: null },
      });
    });
  });

  describe('the changes of the other providers', () => {
    it.each([
      {
        change: 'logOut',
        method: 'logOutOfProvider',
        run: (providers: ReturnType<typeof useModelProviders>) => providers.logOut('openai'),
      },
      {
        change: 'pasteKey',
        method: 'saveProviderKeyFromClipboard',
        run: (providers: ReturnType<typeof useModelProviders>) => providers.pasteKey('openai'),
      },
    ] as const)('$change: writes the providers it answers, and tells the models changed', async ({ method, run }) => {
      const app = createProvidersApp({ [method]: () => Promise.resolve(SIGNED_OUT), listModels: () => new Promise(() => undefined) });
      const { providers, onModelsChange } = await mountProviders(app);

      await run(providers);

      expect({
        calls: app.devaim[method].mock.calls,
        cached: readCachedProviders(app),
        models: onModelsChange.mock.calls.length,
        errors: providers.errors.value,
      }).toEqual({
        calls: [['openai']],
        cached: SIGNED_OUT,
        models: 1,
        errors: { vertex: null, claude: null, others: null },
      });
    });

    it('says why a change failed above the other providers, reads them again, and forgets why as the next change starts', async () => {
      const failure = new UserFacingError('errors.providers.noKeyInClipboard');
      const listModelProviders = vi.fn().mockResolvedValueOnce(LIST).mockResolvedValue(SIGNED_OUT);
      const { call, answers } = answerWhenTold<[string], ModelProviderList>();
      const app = createProvidersApp({
        listModelProviders,
        saveProviderKeyFromClipboard: () => Promise.reject(failure),
        logOutOfProvider: call,
      });
      const { providers, onModelsChange } = await mountProviders(app);

      await providers.pasteKey('anthropic');
      const afterFailure = { errors: providers.errors.value, failures: providers.failures.value.others, shown: providers.providers.value };
      void providers.logOut('openai');

      expect({ afterFailure, errors: providers.errors.value, models: onModelsChange.mock.calls.length, held: answers.length }).toEqual({
        afterFailure: { errors: { vertex: null, claude: null, others: failure }, failures: 1, shown: SIGNED_OUT },
        errors: { vertex: null, claude: null, others: null },
        models: 0,
        held: 1,
      });
    });

    it('forgets why a change failed once the user signed in elsewhere', async () => {
      const failure = new UserFacingError('errors.providers.noKeyInClipboard');
      const app = createProvidersApp({ saveProviderKeyFromClipboard: () => Promise.reject(failure) });
      const { providers } = await mountProviders(app);
      await providers.pasteKey('anthropic');

      providers.forgetOthersError();

      expect(providers.errors.value.others).toBeNull();
    });

    it('signs in to OpenRouter once at a time, and says it does until the sign-in ends', async () => {
      const { call, answers } = answerWhenTold<[], ModelProviderList>();
      const app = createProvidersApp({ signInToOpenRouter: call });
      const { providers, onModelsChange } = await mountProviders(app);

      const first = providers.signInToOpenRouter();
      void providers.signInToOpenRouter();
      const whileSigningIn = providers.isSigningInToOpenRouter.value;
      answers[0]?.resolve(LIST);
      await first;

      expect({
        whileSigningIn,
        after: providers.isSigningInToOpenRouter.value,
        calls: app.devaim.signInToOpenRouter.mock.calls.length,
        models: onModelsChange.mock.calls.length,
      }).toEqual({
        whileSigningIn: true,
        after: false,
        calls: 1,
        models: 1,
      });
    });

    it('stops saying it signs in to OpenRouter when the sign-in fails, and says why', async () => {
      const failure = new UserFacingError('errors.openRouter.signInTimeout');
      const app = createProvidersApp({ signInToOpenRouter: () => Promise.reject(failure) });
      const { providers } = await mountProviders(app);

      await providers.signInToOpenRouter();

      expect({ isSigningIn: providers.isSigningInToOpenRouter.value, error: providers.errors.value.others }).toEqual({
        isSigningIn: false,
        error: failure,
      });
    });

    it('opens the page that gives a key in the browser, and nothing for a provider without one', async () => {
      const app = createProvidersApp({ openExternal: () => Promise.resolve() });
      const { providers } = await mountProviders(app);

      providers.openKeyPage(CLAUDE_API);
      providers.openKeyPage(CHATGPT);

      expect(app.devaim.openExternal.mock.calls).toEqual([['https://console.anthropic.com/settings/keys']]);
    });
  });

  describe('the form of Vertex AI', () => {
    it('shows the project and the region of the settings until the user types, and saves what it shows, trimmed', async () => {
      const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
      const app = createProvidersApp({
        updateSettings: call,
        fetchVertexStatus: () => Promise.resolve(VERTEX),
        listModels: () => new Promise(() => undefined),
      });
      const { providers } = await mountProviders(app);
      const before = { projectId: providers.vertexProjectId.value, location: providers.vertexLocation.value };

      providers.vertexProjectId.value = ' acme-ai ';
      writeSettings(app.data.queryClient, { ...SETTINGS, vertexLocation: 'europe-west4' });
      const typed = { projectId: providers.vertexProjectId.value, location: providers.vertexLocation.value };
      providers.saveVertex();
      await vi.waitFor(() => {
        expect(answers).toHaveLength(1);
      });

      expect({ before, typed, isSaving: providers.isSavingVertex.value, sent: app.devaim.updateSettings.mock.calls }).toEqual({
        before: { projectId: '', location: 'us-east5' },
        typed: { projectId: ' acme-ai ', location: 'europe-west4' },
        isSaving: true,
        sent: [[{ vertexProjectId: 'acme-ai', vertexLocation: 'europe-west4' }]],
      });
    });

    it('follows the settings again once saved, reads Vertex AI and the providers again, and tells the models changed', async () => {
      const saved = { ...SETTINGS, vertexProjectId: 'acme-ai' };
      const app = createProvidersApp({
        updateSettings: () => Promise.resolve(saved),
        fetchClaudeSubscription: () => new Promise(() => undefined),
      });
      const { providers, onModelsChange } = await mountProviders(app);
      providers.vertexProjectId.value = 'acme-ai ';

      providers.saveVertex();

      await vi.waitFor(() => {
        expect(onModelsChange).toHaveBeenCalledOnce();
      });
      await vi.waitFor(() => {
        expect(countReads(app.devaim)).toEqual({ vertex: 2, providers: 2 });
      });
      expect({
        projectId: providers.vertexProjectId.value,
        isSaving: providers.isSavingVertex.value,
        error: providers.errors.value.vertex,
      }).toEqual({
        projectId: 'acme-ai',
        isSaving: false,
        error: null,
      });
    });

    it('keeps what the user types while a save runs, once that save ends', async () => {
      const save = answerWhenTold<[SettingsChanges], Settings>();
      const app = createProvidersApp({ updateSettings: save.call, listModels: () => new Promise(() => undefined) });
      const { providers } = await mountProviders(app);
      providers.vertexProjectId.value = 'acme-ai';
      providers.saveVertex();
      await vi.waitFor(() => {
        expect(save.answers).toHaveLength(1);
      });

      providers.vertexProjectId.value = 'acme-ai-two';
      save.answers[0]?.resolve({ ...SETTINGS, vertexProjectId: 'acme-ai' });

      await vi.waitFor(() => {
        expect(providers.isSavingVertex.value).toBe(false);
      });
      expect(providers.vertexProjectId.value).toBe('acme-ai-two');
    });

    it('keeps the typing and says why under Vertex AI when the save fails, then forgets why as the next save starts', async () => {
      const failure = new Error('EACCES: permission denied');
      const { call, answers } = answerWhenTold<[SettingsChanges], Settings>();
      const app = createProvidersApp({ updateSettings: call, fetchSettings: () => Promise.resolve(SETTINGS) });
      const { providers, onModelsChange } = await mountProviders(app);
      providers.vertexProjectId.value = 'acme-ai';
      providers.saveVertex();
      await vi.waitFor(() => {
        expect(answers).toHaveLength(1);
      });
      answers[0]?.reject(failure);
      await vi.waitFor(() => {
        expect(providers.errors.value.vertex).toBe(failure);
      });
      const afterFailure = {
        projectId: providers.vertexProjectId.value,
        failures: providers.failures.value,
        models: onModelsChange.mock.calls.length,
      };

      providers.saveVertex();

      await vi.waitFor(() => {
        expect(providers.errors.value.vertex).toBeNull();
      });
      expect(afterFailure).toEqual({ projectId: 'acme-ai', failures: { vertex: 1, claude: 0, others: 0 }, models: 0 });
    });

    it('forgets why the save failed as a change of the switch of Vertex AI starts, and the other way round', async () => {
      const saveFailure = new Error('EACCES: permission denied, open settings.json');
      const switchFailure = new Error('EACCES: permission denied, open settings.json.tmp');
      const save = answerWhenTold<[SettingsChanges], Settings>();
      const toggle = answerWhenTold<[string, boolean], Settings>();
      const app = createProvidersApp({
        updateSettings: save.call,
        setProviderEnabled: toggle.call,
        fetchSettings: () => Promise.resolve(SETTINGS),
      });
      const { providers } = await mountProviders(app);
      providers.saveVertex();
      await vi.waitFor(() => {
        expect(save.answers).toHaveLength(1);
      });
      save.answers[0]?.reject(saveFailure);
      await vi.waitFor(() => {
        expect(providers.errors.value.vertex).toBe(saveFailure);
      });

      void providers.setEnabled('google-vertex', false);
      const whileSwitchSaves = providers.errors.value.vertex;
      toggle.answers[0]?.reject(switchFailure);
      await vi.waitFor(() => {
        expect(providers.errors.value.vertex).toBe(switchFailure);
      });
      providers.saveVertex();
      await vi.waitFor(() => {
        expect(save.answers).toHaveLength(2);
      });

      expect({ whileSwitchSaves, whileFormSaves: providers.errors.value.vertex }).toEqual({ whileSwitchSaves: null, whileFormSaves: null });
    });
  });
});
