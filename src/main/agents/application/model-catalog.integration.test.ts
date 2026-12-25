import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { ModelInfo } from '#shared/contract';
import { createScriptedConfirmation, createTestModelCatalogStore, createTestSettings } from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { deleteLocalModel, pullLocalModel } from './agent-services.ts';
import { connectClaudeSubscription, createClaudeConnectionState, disconnectClaudeSubscription } from './claude-subscription.ts';
import {
  fetchLastModels,
  fetchModelCatalog,
  fetchModelCatalogForCheck,
  findTurnedOffSwitchNow,
  invalidateModelCatalog,
  listModels,
} from './model-catalog.ts';
import { logOutOfProvider } from './provider-accounts.ts';
import { completeProviderOAuthSignIn, connectProviderWithApiKey, pollProviderOAuthSignIn } from './provider-sign-in.ts';

const MAX_TURNS = 100;
const GPT: ModelInfo = { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] };
const OPUS: ModelInfo = { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: [] };
const ZEN: ModelInfo = { id: 'opencode/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'opencode', variants: [] };
const BIG_PICKLE: ModelInfo = { id: 'opencode/big-pickle', name: 'Big Pickle', providerId: 'opencode', variants: [] };

function createSettingsWithProvidersOff(providerIds: string[]) {
  const settings = createTestSettings(createTemporaryDirectory());
  settings.saveDisabledProviderIds(providerIds);
  return settings;
}

// Starts devaim on what the last run left. OpenCode answers each list when the test gives it.
function startRun({ settings = createTestSettings(createTemporaryDirectory()), savedModelCatalog = createTestModelCatalogStore() } = {}) {
  const listings: Array<PromiseWithResolvers<ModelInfo[]>> = [];
  const refreshes: Array<boolean | undefined> = [];
  const dependencies = {
    settings,
    savedModelCatalog,
    opencode: {
      listModels(_configContent: string, options?: { refresh: boolean }) {
        const listing = Promise.withResolvers<ModelInfo[]>();
        listings.push(listing);
        refreshes.push(options?.refresh);
        return listing.promise;
      },
    },
    localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
  };
  const waitForListing = async (listingNumber: number) => {
    for (let turn = 0; turn < MAX_TURNS && listings.length < listingNumber; turn += 1) await setImmediate();
    const listing = listings[listingNumber - 1];
    assert.ok(listing, `devaim asked OpenCode for its models ${listings.length} times, not ${listingNumber}.`);
    return listing;
  };
  return {
    dependencies,
    refreshes,
    answer: async (listingNumber: number, models: ModelInfo[]) => (await waitForListing(listingNumber)).resolve(models),
    fail: async (listingNumber: number) => (await waitForListing(listingNumber)).reject(new Error('OpenCode did not list its models.')),
  };
}

// Runs devaim until OpenCode has listed the models, and gives what the next run starts with.
async function runOnce(models: ModelInfo[]) {
  const { dependencies, answer } = startRun();
  await answerList(dependencies, answer, models);
  return { settings: dependencies.settings, savedModelCatalog: dependencies.savedModelCatalog };
}

async function answerList(
  dependencies: Parameters<typeof fetchModelCatalog>[0],
  answer: (listingNumber: number, models: ModelInfo[]) => Promise<void>,
  models: ModelInfo[],
) {
  const listing = fetchModelCatalog(dependencies, { refresh: false });
  await answer(1, models);
  await listing;
}

type ChangeDependencies = Parameters<typeof disconnectClaudeSubscription>[0] &
  Parameters<typeof logOutOfProvider>[0] &
  Parameters<typeof connectProviderWithApiKey>[0] &
  Parameters<typeof deleteLocalModel>[0];

// What the changes of the models need, with the list of the last run. Each change works, on fakes that do nothing.
function setUpChanges(): ChangeDependencies {
  const signIn = { poll: async () => ({ status: 'complete' }), complete: async () => {}, close: () => {} };
  return {
    ...startRun().dependencies,
    savedModelCatalog: createTestModelCatalogStore({ key: 'a-hash', models: [GPT] }),
    confirmation: createScriptedConfirmation(),
    variables: {},
    claudeConnection: createClaudeConnectionState(),
    claude: { fetchAccount: async () => ({ isInstalled: true, isLoggedIn: true }) },
    googleCloud: { hasApplicationDefaultCredentials: () => false },
    providerSignInSessions: { get: () => signIn, delete: () => {} },
    opencode: {
      listProviderAccounts: async () => [],
      fetchIntegrationMethods: async () => [],
      connectProviderWithKey: async () => {},
      connectExternalLogin: async () => ({ isConnected: true }),
    },
    localModels: { listPullingModels: () => [], pull: async () => 'downloaded', deleteModel: async () => {} },
  } as unknown as ChangeDependencies;
}

const includes =
  ({ id }: ModelInfo) =>
  (models: ModelInfo[]) =>
    models.some((model) => model.id === id);

describe('fetchModelCatalogForCheck', () => {
  it('gives the list of the last run at once, while the others wait for the one that OpenCode gives now', async () => {
    const { dependencies, answer } = startRun(await runOnce([GPT]));
    const newList = fetchModelCatalog(dependencies, { refresh: false });

    const forCheck = await fetchModelCatalogForCheck(dependencies, includes(GPT));

    await answer(1, [GPT, OPUS]);
    assert.deepEqual({ forCheck, newList: await newList }, { forCheck: [GPT], newList: [GPT, OPUS] });
  });

  it('waits for the list that OpenCode gives now when the check fails on the one of the last run', async () => {
    const { dependencies, refreshes, answer } = startRun(await runOnce([GPT]));

    const forCheck = fetchModelCatalogForCheck(dependencies, includes(OPUS));

    await answer(1, [GPT]);
    assert.deepEqual({ models: await forCheck, refreshes }, { models: [GPT], refreshes: [false] });
  });

  it('has OpenCode list the models again when the check fails on a list of this run', async () => {
    const { dependencies, refreshes, answer } = startRun();
    await answerList(dependencies, answer, [GPT]);

    const forCheck = fetchModelCatalogForCheck(dependencies, includes(OPUS));

    await answer(2, [GPT, OPUS]);
    assert.deepEqual({ models: await forCheck, refreshes }, { models: [GPT, OPUS], refreshes: [false, true] });
  });

  it('gives the list before while OpenCode lists the models again', async () => {
    const { dependencies, answer } = startRun();
    await answerList(dependencies, answer, [GPT]);
    const newList = fetchModelCatalog(dependencies, { refresh: true });

    const forCheck = await fetchModelCatalogForCheck(dependencies, includes(GPT));

    await answer(2, [OPUS]);
    assert.deepEqual({ forCheck, newList: await newList }, { forCheck: [GPT], newList: [OPUS] });
  });

  it('never gives the list of the last run for another config', async () => {
    const lastRun = await runOnce([GPT, OPUS]);
    lastRun.settings.saveDisabledProviderIds(['anthropic']);
    const { dependencies, answer } = startRun(lastRun);

    const forCheck = fetchModelCatalogForCheck(dependencies, includes(OPUS));

    await answer(1, [GPT]);
    assert.deepEqual(await forCheck, [GPT]);
  });

  it('gives no list from before a sign-out, in this run or in the next one', async () => {
    const lastRun = await runOnce([GPT, OPUS]);
    const { dependencies, answer } = startRun(lastRun);
    await answerList(dependencies, answer, [GPT, OPUS]);
    invalidateModelCatalog(dependencies);
    const nextRun = startRun(lastRun);

    const [inThisRun, inTheNextOne] = [dependencies, nextRun.dependencies].map((run) => fetchModelCatalogForCheck(run, includes(OPUS)));

    await answer(2, [GPT]);
    await nextRun.answer(1, [GPT]);
    assert.deepEqual([await inThisRun, await inTheNextOne], [[GPT], [GPT]]);
  });

  it('never keeps for the next run a list that a sign-out made wrong while OpenCode gave it', async () => {
    const { dependencies, answer } = startRun();
    const listing = fetchModelCatalog(dependencies, { refresh: false });
    await setImmediate();
    invalidateModelCatalog(dependencies);
    await answer(1, [GPT, OPUS]);
    await listing;

    const saved = dependencies.savedModelCatalog.fetch();

    assert.equal(saved, null);
  });

  itParam(
    'gives ${value.title} when OpenCode cannot list its models',
    [
      { title: 'the list of the last run', lastModels: [GPT], expected: [GPT] },
      { title: 'nothing without a list that passes the check', lastModels: [OPUS], expected: null },
    ],
    async ({ lastModels, expected }) => {
      const { dependencies, fail } = startRun(await runOnce(lastModels));
      const newList = fetchModelCatalog(dependencies, { refresh: false });
      await fail(1);
      await assert.rejects(newList);

      const forCheck = fetchModelCatalogForCheck(dependencies, includes(GPT));

      await fail(2);
      assert.deepEqual(await forCheck, expected);
    },
  );

  it('gives the next run the list of its own config, once the user changed a switch', async () => {
    const { dependencies, answer } = startRun();
    await answerList(dependencies, answer, [GPT, OPUS]);
    dependencies.settings.saveDisabledProviderIds(['anthropic']);
    const listing = fetchModelCatalog(dependencies, { refresh: false });
    await answer(2, [GPT]);
    await listing;
    const nextRun = startRun(dependencies);

    const forCheck = await fetchModelCatalogForCheck(nextRun.dependencies, includes(GPT));

    dependencies.settings.saveDisabledProviderIds([]);
    const forTheOtherConfig = fetchModelCatalogForCheck(nextRun.dependencies, includes(GPT));
    await nextRun.answer(2, [OPUS]);
    assert.deepEqual({ forCheck, forTheOtherConfig: await forTheOtherConfig }, { forCheck: [GPT], forTheOtherConfig: [OPUS] });
  });

  it('gives nothing when devaim cannot build the config', async () => {
    const { dependencies } = startRun();
    dependencies.localModels.isRunning = () => Promise.reject(new Error('Ollama answered 500'));

    const forCheck = await fetchModelCatalogForCheck(dependencies, includes(GPT));

    assert.equal(forCheck, null);
  });
});

describe('invalidateModelCatalog', () => {
  itParam<{ title: string; change(dependencies: ChangeDependencies): Promise<unknown> }>(
    'forgets the list of the last run once the user ${value.title}',
    [
      { title: 'connected the Claude plan', change: connectClaudeSubscription },
      { title: 'disconnected the Claude plan', change: disconnectClaudeSubscription },
      { title: 'signed out of a provider', change: (dependencies) => logOutOfProvider(dependencies, 'openai') },
      {
        title: 'connected a provider with a key',
        change: (dependencies) => connectProviderWithApiKey(dependencies, { providerId: 'openai', key: 'sk-demo' }),
      },
      { title: 'signed in to a provider in the browser', change: (dependencies) => pollProviderOAuthSignIn(dependencies, 'con_1') },
      {
        title: 'signed in to a provider with a code',
        change: (dependencies) => completeProviderOAuthSignIn(dependencies, { attemptId: 'con_1', code: 'CODE-42' }),
      },
      { title: 'downloaded a local model', change: (dependencies) => pullLocalModel(dependencies, 'qwen3:4b', () => {}) },
      { title: 'deleted a local model', change: (dependencies) => deleteLocalModel(dependencies, 'qwen3:4b') },
    ],
    async ({ change }) => {
      const dependencies = setUpChanges();

      await change(dependencies);

      assert.equal(dependencies.savedModelCatalog.fetch(), null);
    },
  );
});

describe('fetchLastModels', () => {
  it('gives the list of the last run, and waits for OpenCode only without one', async () => {
    const secondRun = startRun(await runOnce([GPT]));
    const firstRun = startRun();
    const withoutLastRun = fetchLastModels(firstRun.dependencies);

    const withLastRun = await fetchLastModels(secondRun.dependencies);

    await firstRun.answer(1, [OPUS]);
    assert.deepEqual({ withLastRun, withoutLastRun: await withoutLastRun }, { withLastRun: [GPT], withoutLastRun: [OPUS] });
  });
});

describe('findTurnedOffSwitchNow', () => {
  it('finds no switch when devaim cannot build the config', async () => {
    const { dependencies } = startRun();
    dependencies.localModels.isRunning = () => Promise.reject(new Error('Ollama answered 500'));

    const turnedOffSwitch = await findTurnedOffSwitchNow(dependencies, ZEN.id);

    assert.equal(turnedOffSwitch, null);
  });

  it('has OpenCode list the models once, even when it cannot', async () => {
    const { dependencies, refreshes, fail } = startRun();
    const turnedOffSwitch = findTurnedOffSwitchNow(dependencies, ZEN.id);
    await fail(1);

    const found = await turnedOffSwitch;

    assert.deepEqual({ found, listingCount: refreshes.length }, { found: null, listingCount: 1 });
  });

  it('knows at once that a model of the last list is no free model turned off', async () => {
    const { dependencies } = startRun(await runOnce([ZEN]));

    const turnedOffSwitch = await findTurnedOffSwitchNow(dependencies, ZEN.id);

    assert.equal(turnedOffSwitch, null);
  });

  itParam(
    'waits for OpenCode to tell ${value.title}, when the last list does not have it',
    [
      { title: 'a new model', listed: [ZEN], expected: null },
      { title: 'a free model turned off', listed: [GPT], expected: { kind: 'free-models' } },
    ],
    async ({ listed, expected }) => {
      const { dependencies, answer } = startRun(await runOnce([GPT]));

      const turnedOffSwitch = findTurnedOffSwitchNow(dependencies, ZEN.id);

      await answer(1, listed);
      assert.deepEqual(await turnedOffSwitch, expected);
    },
  );
});

describe('fetchModelCatalog', () => {
  it('has OpenCode list the models again once two lists at the same time failed', async () => {
    const { dependencies, answer, fail } = startRun();
    const lists = [fetchModelCatalog(dependencies, { refresh: false }), fetchModelCatalog(dependencies, { refresh: true })];
    await fail(1);
    await fail(2);
    await Promise.allSettled(lists);

    const models = fetchModelCatalog(dependencies, { refresh: false });

    await answer(3, [GPT]);
    assert.deepEqual(await models, [GPT]);
  });

  it('never goes back to a list from before a sign-out, even when OpenCode cannot list the models again', async () => {
    const { dependencies, answer, fail } = startRun();
    await answerList(dependencies, answer, [GPT, OPUS]);
    const refresh = fetchModelCatalog(dependencies, { refresh: true });
    await setImmediate();
    invalidateModelCatalog(dependencies);
    await fail(2);
    await assert.rejects(refresh);

    const models = fetchModelCatalog(dependencies, { refresh: false });

    await answer(3, [GPT]);
    assert.deepEqual(await models, [GPT]);
  });

  it('goes back to the list before when OpenCode cannot list the models again', async () => {
    const { dependencies, refreshes, answer, fail } = startRun();
    await answerList(dependencies, answer, [GPT]);
    const refresh = fetchModelCatalog(dependencies, { refresh: true });
    await fail(2);
    await assert.rejects(refresh);

    const models = await fetchModelCatalog(dependencies, { refresh: false });

    assert.deepEqual({ models, listingCount: refreshes.length }, { models: [GPT], listingCount: 2 });
  });

  it('lists the models again when the provider selection changes, and reuses the list otherwise', async () => {
    let isOllamaRunning = false;
    const configContents: string[] = [];
    const dependencies = {
      settings: createTestSettings(createTemporaryDirectory()),
      opencode: {
        listModels: async (configContent: string) => {
          configContents.push(configContent);
          return [];
        },
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: {
        baseUrl: 'http://127.0.0.1:11434',
        isRunning: async () => isOllamaRunning,
        listModels: async () => [generateOllamaModel({ name: 'qwen3:4b' })],
      },
    } as unknown as Parameters<typeof fetchModelCatalog>[0];
    await fetchModelCatalog(dependencies, { refresh: true });
    await fetchModelCatalog(dependencies, { refresh: false });
    isOllamaRunning = true;

    await fetchModelCatalog(dependencies, { refresh: false });

    assert.deepEqual(
      configContents.map((configContent) => Object.keys((JSON.parse(configContent) as { providers?: object }).providers ?? {})),
      [[], ['ollama']],
    );
  });

  it('leaves out the models of a provider turned off', async () => {
    const homedir = createTemporaryDirectory();
    const dependencies = {
      settings: createSettingsWithProvidersOff(['anthropic']),
      opencode: createTestOpencode({
        homedir,
        environment: () => ({ XDG_CONFIG_HOME: homedir }),
      }),
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    };

    const models = await fetchModelCatalog(dependencies, { refresh: true });

    assert.deepEqual(
      models.map((model) => model.id),
      ['openai/gpt-5'],
    );
  });

  it('lists the models again once the free models are turned on', async () => {
    let listingCount = 0;
    const settings = createTestSettings(createTemporaryDirectory());
    const dependencies = {
      settings,
      opencode: {
        listModels: async () => {
          listingCount += 1;
          return [];
        },
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    };
    await fetchModelCatalog(dependencies, { refresh: true });
    settings.update({ areFreeModelsEnabled: true });

    await fetchModelCatalog(dependencies, { refresh: false });

    assert.equal(listingCount, 2);
  });

  it('asks OpenCode for a new server only when it refreshes the list', async () => {
    const listings: Array<{ refresh: boolean } | undefined> = [];
    const settings = createTestSettings(createTemporaryDirectory());
    const dependencies = {
      settings,
      opencode: {
        listModels: async (_configContent: string, options?: { refresh: boolean }) => {
          listings.push(options);
          return [];
        },
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    };
    await fetchModelCatalog(dependencies, { refresh: false });

    await fetchModelCatalog(dependencies, { refresh: true });

    assert.deepEqual(listings, [{ refresh: false }, { refresh: true }]);
  });

  it('shares a model list that OpenCode is still building', async () => {
    let listingCount = 0;
    const dependencies = {
      settings: createTestSettings(createTemporaryDirectory()),
      opencode: {
        listModels: async () => {
          listingCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 50));
          return [{ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] }];
        },
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    } as unknown as Parameters<typeof fetchModelCatalog>[0];

    const catalogs = await Promise.all([
      fetchModelCatalog(dependencies, { refresh: true }),
      fetchModelCatalog(dependencies, { refresh: false }),
    ]);

    assert.deepEqual({ listingCount, isShared: catalogs[0] === catalogs[1] }, { listingCount: 1, isShared: true });
  });

  it('drops claude-agent variants that the installed Claude Code CLI does not accept', async () => {
    const dependencies = {
      settings: createTestSettings(createTemporaryDirectory()),
      opencode: {
        listModels: async () => [
          {
            id: 'claude-agent/opus',
            name: 'Opus 5.5',
            providerId: 'claude-agent',
            variants: ['low', 'medium', 'high', 'xhigh', 'max'],
          },
          { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'high', 'xhigh'] },
        ],
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
      claude: { fetchSupportedEfforts: async () => ['low', 'medium', 'high', 'max'] },
    };

    const models = await fetchModelCatalog(dependencies, { refresh: true });

    assert.deepEqual(
      models.map(({ id, variants }) => ({ id, variants })),
      [
        { id: 'claude-agent/opus', variants: ['low', 'medium', 'high', 'max'] },
        { id: 'openai/gpt-5', variants: ['low', 'high', 'xhigh'] },
      ],
    );
  });
});

describe('listModels', () => {
  it('waits for the list that OpenCode gives now, and never shows the one of the last run', async () => {
    const { dependencies, answer } = startRun(await runOnce([GPT]));

    const modelList = listModels(dependencies, { refresh: false });

    await answer(1, [GPT, OPUS]);
    assert.deepEqual((await modelList).models, [GPT, OPUS]);
  });

  it('says which providers are turned off, next to the models', async () => {
    const dependencies = {
      settings: createSettingsWithProvidersOff(['anthropic']),
      opencode: { listModels: async () => [{ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] }] },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    };

    const modelList = await listModels(dependencies, { refresh: true });

    assert.deepEqual(modelList, {
      models: [{ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] }],
      areModelsListed: true,
      disabledProviderIds: ['anthropic'],
      providerLabels: { anthropic: { raw: 'Claude API' } },
      areFreeModelsEnabled: false,
    });
  });

  it('still says which providers are turned off when OpenCode cannot list its models', async () => {
    const dependencies = {
      settings: createSettingsWithProvidersOff(['anthropic']),
      opencode: {
        listModels: async (): Promise<ModelInfo[]> => {
          throw new Error('OpenCode did not list its models in time.');
        },
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    };

    const modelList = await listModels(dependencies, { refresh: true });

    assert.deepEqual(modelList, {
      models: [],
      areModelsListed: false,
      disabledProviderIds: ['anthropic'],
      providerLabels: { anthropic: { raw: 'Claude API' } },
      areFreeModelsEnabled: false,
    });
  });

  itParam(
    'lists the models again when the user ${value.title} while OpenCode lists them',
    [
      {
        title: 'turns a provider on',
        reads: [{ change: (settings: SettingsStore) => settings.saveDisabledProviderIds([]), listed: [GPT] }, { listed: [GPT, OPUS] }],
        models: [GPT, OPUS],
      },
      {
        title: 'turns the free models on',
        reads: [
          { change: (settings: SettingsStore) => settings.update({ areFreeModelsEnabled: true }), listed: [GPT] },
          { listed: [GPT, BIG_PICKLE] },
        ],
        models: [GPT, BIG_PICKLE],
      },
      {
        title: 'turns a provider on and another one off',
        reads: [{ change: (settings: SettingsStore) => settings.saveDisabledProviderIds(['openai']), listed: [GPT] }, { listed: [OPUS] }],
        models: [OPUS],
      },
      {
        title: 'turns a provider on, then off again,',
        reads: [
          { change: (settings: SettingsStore) => settings.saveDisabledProviderIds([]), listed: [GPT] },
          { change: (settings: SettingsStore) => settings.saveDisabledProviderIds(['anthropic']), listed: [GPT, OPUS] },
          { listed: [GPT] },
        ],
        models: [GPT],
      },
      {
        title: 'turns a provider on, and this list fails,',
        reads: [{ change: (settings: SettingsStore) => settings.saveDisabledProviderIds([]), listed: null }, { listed: [GPT, OPUS] }],
        models: [GPT, OPUS],
      },
    ],
    async ({ reads, models }) => {
      const settings = createSettingsWithProvidersOff(['anthropic']);
      const refreshes: unknown[] = [];
      const dependencies = {
        settings,
        opencode: {
          async listModels(_configContent: string, options?: { refresh: boolean }) {
            const { change, listed } = reads[refreshes.length] ?? { listed: [] };
            refreshes.push(options?.refresh);
            change?.(settings);
            if (!listed) throw new Error('OpenCode did not list its models in time.');
            return listed;
          },
        },
        savedModelCatalog: createTestModelCatalogStore(),
        localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
      };

      const modelList = await listModels(dependencies, { refresh: true });

      assert.deepEqual(
        { models: modelList.models, areModelsListed: modelList.areModelsListed, refreshes },
        { models, areModelsListed: true, refreshes: [true, ...reads.slice(1).map(() => false)] },
      );
    },
  );

  it('leaves out the models of a provider turned off even when another OpenCode config allows it', async () => {
    const dependencies = {
      settings: createSettingsWithProvidersOff(['anthropic']),
      opencode: {
        listModels: async () => [
          { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: [] },
          { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] },
        ],
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    };

    const { models } = await listModels(dependencies, { refresh: true });

    assert.deepEqual(
      models.map(({ id }) => id),
      ['openai/gpt-5'],
    );
  });
});
