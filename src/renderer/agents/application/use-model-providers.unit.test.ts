import { describe, expect, it, vi } from 'vitest';
import { settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import type { ModelProviderList, Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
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
const OPENROUTER = generateModelProvider({ id: 'openrouter', label: 'OpenRouter', connectMethod: 'openrouter-sign-in' });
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
      failures: providers.failures.value,
      reads: { ...countReads(app.devaim), settings: app.devaim.fetchSettings.mock.calls.length },
    }).toEqual({
      vertex: VERTEX,
      providers: LIST,
      turnedOff: ['mistral'],
      failures: new Map(),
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

    it('says why the switch of a provider was not saved, for that provider only', async () => {
      const failure = new UserFacingError('errors.settings.keychainUnavailable');
      const app = createProvidersApp({ setProviderEnabled: () => Promise.reject(failure), fetchSettings: () => Promise.resolve(SETTINGS) });
      const { providers, onModelsChange } = await mountProviders(app);

      await providers.setEnabled('openai', false);

      expect({
        failures: providers.failures.value,
        switching: providers.switching.value.size,
        cached: readCachedSettings(app)?.disabledProviderIds,
        models: onModelsChange.mock.calls.length,
      }).toEqual({
        failures: new Map([['openai', { error: failure, count: 1 }]]),
        switching: 0,
        cached: ['mistral'],
        models: 0,
      });
    });

    type Starter = (providers: ReturnType<typeof useModelProviders>) => void;
    it.each<{ starter: string; start: Starter; providerId: string }>([
      {
        starter: 'the switch of Vertex AI',
        start: (providers) => void providers.setEnabled('google-vertex', true),
        providerId: 'google-vertex',
      },
      {
        starter: 'a save of Vertex AI',
        start: (providers) => {
          providers.saveVertex();
        },
        providerId: 'google-vertex',
      },
      {
        starter: 'the switch of the Claude plan',
        start: (providers) => void providers.setEnabled('claude-agent', true),
        providerId: 'claude-agent',
      },
      {
        starter: 'the switch of another provider',
        start: (providers) => void providers.setEnabled('anthropic', false),
        providerId: 'anthropic',
      },
      { starter: 'a button of its card', start: (providers) => void providers.pasteKey(CLAUDE_API), providerId: 'anthropic' },
      {
        starter: 'a dialog that connected it',
        start: (providers) => {
          providers.endConnection(CLAUDE_API);
        },
        providerId: 'anthropic',
      },
    ])('forgets why the last change of a provider failed, and only that, at the start of $starter', async ({ start, providerId }) => {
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
      await providers.pasteKey(CLAUDE_API);
      await vi.waitFor(() => {
        expect(providers.switching.value.size).toBe(0);
      });
      const before = [...providers.failures.value.keys()].sort();

      start(providers);

      expect({ before, after: [...providers.failures.value.keys()].sort() }).toEqual({
        before: ['anthropic', 'claude-agent', 'google-vertex'],
        after: before.filter((id) => id !== providerId),
      });
    });
  });

  describe('the buttons of the other providers', () => {
    const PASTED = text('settings.providers.connectedStatus', { provider: 'Claude API' });

    it.each([
      {
        change: 'logOut',
        method: 'logOutOfProvider',
        action: 'disconnect',
        provider: CHATGPT,
        args: ['openai'],
        said: text('settings.providers.disconnectedStatus', { provider: 'ChatGPT' }),
      },
      {
        change: 'pasteKey',
        method: 'saveProviderKeyFromClipboard',
        action: 'paste-key',
        provider: CLAUDE_API,
        args: ['anthropic'],
        said: PASTED,
      },
      {
        change: 'signInToOpenRouter',
        method: 'signInToOpenRouter',
        action: 'openrouter-sign-in',
        provider: OPENROUTER,
        args: [],
        said: text('settings.providers.connectedStatus', { provider: 'OpenRouter' }),
      },
    ] as const)(
      '$change: runs once at a time, writes the providers it answers, says it worked, and tells the models changed',
      async ({ change, method, action, provider, args, said }) => {
        const { call, answers } = answerWhenTold<unknown[], ModelProviderList>();
        const app = createProvidersApp({ [method]: call, listModels: () => new Promise(() => undefined) });
        const { providers, onModelsChange } = await mountProviders(app);

        const first = providers[change](provider);
        await providers[change](provider);
        const whileRunning = { running: providers.running.value, status: providers.status.value, models: onModelsChange.mock.calls.length };
        answers[0]?.resolve(SIGNED_OUT);
        await first;

        expect({
          whileRunning,
          running: providers.running.value,
          calls: app.devaim[method].mock.calls,
          cached: readCachedProviders(app),
          status: providers.status.value,
          models: onModelsChange.mock.calls.length,
          failures: providers.failures.value,
        }).toEqual({
          whileRunning: { running: [{ providerId: provider.id, action }], status: null, models: 0 },
          running: [],
          calls: [args],
          cached: SIGNED_OUT,
          status: said,
          models: 1,
          failures: new Map(),
        });
      },
    );

    it('runs a change while another one runs, of the same provider or of another one', async () => {
      const paste = answerWhenTold<[string], ModelProviderList>();
      const logOut = answerWhenTold<[string], ModelProviderList>();
      const app = createProvidersApp({ saveProviderKeyFromClipboard: paste.call, logOutOfProvider: logOut.call });
      const { providers } = await mountProviders(app);

      void providers.pasteKey(CLAUDE_API);
      void providers.logOut(CLAUDE_API);
      const chatGpt = providers.logOut(CHATGPT);
      const whileAllRun = providers.running.value;
      logOut.answers[1]?.resolve(SIGNED_OUT);
      await chatGpt;

      expect({ whileAllRun, running: providers.running.value }).toEqual({
        whileAllRun: [
          { providerId: 'anthropic', action: 'paste-key' },
          { providerId: 'anthropic', action: 'disconnect' },
          { providerId: 'openai', action: 'disconnect' },
        ],
        running: [
          { providerId: 'anthropic', action: 'paste-key' },
          { providerId: 'anthropic', action: 'disconnect' },
        ],
      });
    });

    it('says nothing when the user keeps the provider', async () => {
      const app = createProvidersApp({ logOutOfProvider: () => Promise.resolve(LIST) });
      const { providers } = await mountProviders(app);

      await providers.logOut(CHATGPT);

      expect(providers.status.value).toBeNull();
    });

    it('says why a change failed for its provider, reads the providers again, and can run again', async () => {
      const failure = new UserFacingError('errors.providers.noKeyInClipboard');
      const listModelProviders = vi.fn().mockResolvedValueOnce(LIST).mockResolvedValue(SIGNED_OUT);
      const app = createProvidersApp({ listModelProviders, saveProviderKeyFromClipboard: () => Promise.reject(failure) });
      const { providers, onModelsChange } = await mountProviders(app);

      await providers.pasteKey(CLAUDE_API);

      expect({
        failures: providers.failures.value,
        status: providers.status.value,
        running: providers.running.value,
        shown: providers.providers.value,
        models: onModelsChange.mock.calls.length,
      }).toEqual({
        failures: new Map([['anthropic', { error: failure, count: 1 }]]),
        status: null,
        running: [],
        shown: SIGNED_OUT,
        models: 0,
      });
    });

    it('counts each failure, even in the same words, so that a screen reader says it again', async () => {
      const failure = new UserFacingError('errors.providers.noKeyInClipboard');
      const app = createProvidersApp({ saveProviderKeyFromClipboard: () => Promise.reject(failure) });
      const { providers } = await mountProviders(app);
      const counts: Array<number | undefined> = [];

      for (let attempt = 0; attempt < 2; attempt += 1) {
        await providers.pasteKey(CLAUDE_API);
        counts.push(providers.failures.value.get('anthropic')?.count);
      }

      expect(counts).toEqual([1, 2]);
    });

    it('says each change that works, even in the same words, and nothing while the next one runs', async () => {
      const { call, answers } = answerWhenTold<[string], ModelProviderList>();
      const app = createProvidersApp({ saveProviderKeyFromClipboard: call });
      const { providers } = await mountProviders(app);
      const said: Array<{ status: unknown; count: number }> = [];
      const read = () => said.push({ status: providers.status.value, count: providers.statusCount.value });

      for (const index of [0, 1]) {
        const paste = providers.pasteKey(CLAUDE_API);
        read();
        answers[index]?.resolve(LIST);
        await paste;
        read();
      }

      expect(said).toEqual([
        { status: null, count: 1 },
        { status: PASTED, count: 2 },
        { status: null, count: 3 },
        { status: PASTED, count: 4 },
      ]);
    });

    it('says nothing any more once a switch changes', async () => {
      const app = createProvidersApp({
        saveProviderKeyFromClipboard: () => Promise.resolve(LIST),
        setProviderEnabled: () => new Promise(() => undefined),
      });
      const { providers } = await mountProviders(app);
      await providers.pasteKey(CLAUDE_API);

      void providers.setEnabled('openai', false);

      expect(providers.status.value).toBeNull();
    });

    it('says a provider is connected once a dialog connected it', async () => {
      const { providers } = await mountProviders(createProvidersApp());

      providers.endConnection(CLAUDE_API);

      expect(providers.status.value).toEqual(PASTED);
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
        failures: providers.failures.value,
        status: providers.status.value,
      }).toEqual({
        projectId: 'acme-ai',
        isSaving: false,
        failures: new Map(),
        status: text('settings.providers.projectSavedStatus', { provider: 'Vertex AI' }),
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
        expect(providers.failures.value.get('google-vertex')?.error).toBe(failure);
      });
      const afterFailure = {
        projectId: providers.vertexProjectId.value,
        status: providers.status.value,
        models: onModelsChange.mock.calls.length,
      };

      providers.saveVertex();

      await vi.waitFor(() => {
        expect(providers.failures.value.has('google-vertex')).toBe(false);
      });
      expect(afterFailure).toEqual({ projectId: 'acme-ai', status: null, models: 0 });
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
        expect(providers.failures.value.get('google-vertex')?.error).toBe(saveFailure);
      });

      void providers.setEnabled('google-vertex', false);
      const whileSwitchSaves = providers.failures.value;
      toggle.answers[0]?.reject(switchFailure);
      await vi.waitFor(() => {
        expect(providers.failures.value.get('google-vertex')?.error).toBe(switchFailure);
      });
      providers.saveVertex();
      await vi.waitFor(() => {
        expect(save.answers).toHaveLength(2);
      });

      expect({ whileSwitchSaves, whileFormSaves: providers.failures.value }).toEqual({
        whileSwitchSaves: new Map(),
        whileFormSaves: new Map(),
      });
    });
  });
});
