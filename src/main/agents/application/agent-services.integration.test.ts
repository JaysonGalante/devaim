import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { ModelInfo, Project } from '#shared/contract';
import { rawText } from '#shared/i18n/text.ts';
import { createScriptedConfirmation, createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { deleteLocalModel, deleteSession, fetchModelCatalog, listModels, listSessionHistory } from './agent-services.ts';
import type { OpencodeSession } from './ports.ts';

type ServiceDependencies = Parameters<typeof listSessionHistory>[0];

const GPT: ModelInfo = { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] };
const OPUS: ModelInfo = { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: [] };
const BIG_PICKLE: ModelInfo = { id: 'opencode/big-pickle', name: 'Big Pickle', providerId: 'opencode', variants: [] };

function setUpHistory(sessions: OpencodeSession[]) {
  const directory = createTemporaryDirectory();
  return {
    settings: createTestSettings(directory, { repoPath: directory }),
    projects: createTestCollection<Project>(directory, 'project'),
    confirmation: createScriptedConfirmation(),
    // OpenCode gives the last sessions, as many as asked.
    opencode: { listSessions: async (_directory: string, count: number) => sessions.slice(0, count) },
  } as unknown as ServiceDependencies;
}

function createSettingsWithProvidersOff(providerIds: string[]) {
  const settings = createTestSettings(createTemporaryDirectory());
  settings.saveDisabledProviderIds(providerIds);
  return settings;
}

describe('listSessionHistory', () => {
  it('lists a session that OpenCode has not titled yet with an empty title and its project', async () => {
    const project = generateProject({ worktreePath: '/worktrees/42-invitations' });
    const dependencies = setUpHistory([{ id: 'ses_main', updated: Date.UTC(2026, 11, 14, 10), directory: '/worktrees/42-invitations' }]);
    dependencies.projects.insert(project);

    const sessions = await listSessionHistory(dependencies);

    assert.deepEqual(sessions, [
      {
        id: 'ses_main',
        title: '',
        directory: '/worktrees/42-invitations',
        updatedAt: '2026-12-14T10:00:00.000Z',
        projectTitle: project.issue.title,
      },
    ]);
  });

  it('holds the last 300', async () => {
    const sessions = Array.from({ length: 301 }, (_, index) => ({ id: `ses_${index}`, updated: 0, directory: '/worktrees/42' }));

    const history = await listSessionHistory(setUpHistory(sessions));

    assert.deepEqual({ count: history.length, last: history.at(-1)?.id }, { count: 300, last: 'ses_299' });
  });
});

describe('deleteSession', () => {
  it('keeps the session of a project when OpenCode cannot delete it', async () => {
    const dependencies = {
      ...setUpHistory([]),
      opencode: { deleteSession: () => Promise.reject(new Error('The database is locked.')) },
    } as unknown as ServiceDependencies;
    const project = generateProject({ agentSessionId: 'ses_main' });
    dependencies.projects.insert(project);

    const act = () => deleteSession(dependencies, 'ses_main', rawText('Fix the invite'));

    await assert.rejects(act, { message: 'The database is locked.' });
    assert.equal(dependencies.projects.fetch(project.id).agentSessionId, 'ses_main');
  });
});

describe('fetchModelCatalog', () => {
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

describe('deleteLocalModel', () => {
  it('invalidates the model catalog and leaves other providers default model and projects untouched', async () => {
    const directory = createTemporaryDirectory();
    const settings = createTestSettings(directory, { defaultModel: 'claude-agent/opus', defaultVariant: 'high' });
    const projects = createTestCollection<Project>(directory, 'project');
    projects.insert(generateProject({ id: 'claude-project', model: 'claude-agent/opus', variant: 'high' }));
    let ollamaModels = [generateOllamaModel({ name: 'qwen3:4b' })];
    let listCalls = 0;
    const dependencies = {
      settings,
      projects,
      confirmation: createScriptedConfirmation([true]),
      opencode: {
        listModels: async () => {
          listCalls += 1;
          return [
            { id: 'claude-agent/opus', name: 'Opus 5.5', providerId: 'claude-agent', variants: ['low', 'medium', 'high', 'max'] },
            ...ollamaModels.map((model) => ({ id: `ollama/${model.name}`, name: model.name, providerId: 'ollama', variants: [] })),
          ];
        },
      },
      localModels: {
        baseUrl: 'http://127.0.0.1:11434',
        isRunning: async () => true,
        listModels: async () => ollamaModels,
        deleteModel: async (name: string) => {
          ollamaModels = ollamaModels.filter((model) => model.name !== name);
        },
      },
    } as unknown as ServiceDependencies;

    const before = await fetchModelCatalog(dependencies, { refresh: true });
    const deleted = await deleteLocalModel(dependencies, 'qwen3:4b');
    const after = await fetchModelCatalog(dependencies, { refresh: false });

    assert.deepEqual(
      {
        deleted,
        listCalls,
        beforeIds: before.map((model) => model.id),
        afterIds: after.map((model) => model.id),
        defaultModel: settings.fetch().defaultModel,
        defaultVariant: settings.fetch().defaultVariant,
        projectModel: projects.fetch('claude-project').model,
        projectVariant: projects.fetch('claude-project').variant,
      },
      {
        deleted: true,
        listCalls: 2,
        beforeIds: ['claude-agent/opus', 'ollama/qwen3:4b'],
        afterIds: ['claude-agent/opus'],
        defaultModel: 'claude-agent/opus',
        defaultVariant: 'high',
        projectModel: 'claude-agent/opus',
        projectVariant: 'high',
      },
    );
  });
});

describe('listModels', () => {
  it('says which providers are turned off, next to the models', async () => {
    const dependencies = {
      settings: createSettingsWithProvidersOff(['anthropic']),
      opencode: { listModels: async () => [{ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] }] },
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
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    };

    const { models } = await listModels(dependencies, { refresh: true });

    assert.deepEqual(
      models.map(({ id }) => id),
      ['openai/gpt-5'],
    );
  });
});
