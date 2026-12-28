import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { assignedIssuesQuery } from '#renderer/issues/index.ts';
import { foldersQuery, projectsQuery } from '#renderer/projects/index.ts';
import { connectSettings } from '#renderer/settings/application/queries.ts';
import { accountsQuery, markSettingsStale, settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import {
  INVOKE_METHODS,
  type InvokeApi,
  type ModelList,
  type Project,
  type SessionSummary,
  type Settings,
  type TerminalStartRequest,
  type VertexStatus,
} from '#shared/contract';
import { rawText } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateMcpServer, generateRecommendedConnectors } from '#test-support/generators/connectors.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateClaudeSubscription } from '#test-support/generators/model-providers.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateSessionSummary } from '#test-support/generators/session-summary.ts';
import { changeSettingsExcept, generateAccounts, generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import {
  type AgentData,
  type AgentTerminalData,
  addMcpServer,
  addRecommendedConnector,
  claudeSubscriptionQuery,
  completeProviderOAuthSignIn,
  connectAgents,
  connectClaudeSubscription,
  connectProviderWithApiKey,
  deleteMcpServer,
  deleteOllamaModel,
  deleteSession,
  disconnectClaudeSubscription,
  logOutOfProvider,
  markConnectorsStale,
  markModelsStale,
  markReviewsStale,
  markSessionHistoryStale,
  mcpServersQuery,
  modelProvidersQuery,
  modelsQuery,
  ollamaStatusQuery,
  pollProviderOAuthSignIn,
  projectConnectorsQuery,
  prepareModels,
  pullOllamaModel,
  readConnectorsAgain,
  readModelProvidersAgain,
  readOllamaStatusAgain,
  readSessionHistoryAgain,
  recommendedConnectorsQuery,
  refreshModels,
  reviewsQuery,
  saveProviderKey,
  saveProviderKeyFromClipboard,
  sessionHistoryQuery,
  setProviderEnabled,
  signInToOpenRouter,
  startTerminal,
  trackAgentStart,
  updateMcpServer,
  vertexStatusQuery,
} from './queries.ts';

type Gateway = AgentData['agents'];

const draft = { name: 'github', target: 'https://api.githubcopilot.com/mcp/' };
const problem = { field: 'name' as const, message: rawText('This name is taken') };
const sessionTitle = rawText('Fix the login');

function setUpAgents(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: AgentData = { queryClient, agents: devaim };
  return { devaim, queryClient, data };
}

// Fills every key of the agents, and keys of the other contexts, so a test sees which ones a change writes and which it
// marks stale. The settings, the accounts and the projects hold what `sources` gives, or a marker.
function seedEveryKey(
  queryClient: QueryClient,
  agents: Gateway,
  sources: { settings?: Settings; accounts?: unknown; projects?: Project[] } = {},
) {
  const keys: Record<string, QueryKey> = {
    models: modelsQuery(agents).queryKey,
    providers: modelProvidersQuery(agents).queryKey,
    vertexStatus: vertexStatusQuery(agents).queryKey,
    claudeSubscription: claudeSubscriptionQuery(agents).queryKey,
    ollamaStatus: ollamaStatusQuery(agents).queryKey,
    mcpServers: mcpServersQuery(agents).queryKey,
    recommendedConnectors: recommendedConnectorsQuery(agents).queryKey,
    projectOneConnectors: projectConnectorsQuery(agents, 'project-1').queryKey,
    projectTwoConnectors: projectConnectorsQuery(agents, 'project-2').queryKey,
    reviews: reviewsQuery(agents, 'project-1').queryKey,
    projectTwoReviews: reviewsQuery(agents, 'project-2').queryKey,
    sessions: sessionHistoryQuery(agents).queryKey,
    settings: settingsQuery(createFakeDevaim()).queryKey,
    accounts: accountsQuery(createFakeDevaim()).queryKey,
    projects: projectsQuery(createFakeDevaim()).queryKey,
    folders: foldersQuery(createFakeDevaim()).queryKey,
    assignedIssues: assignedIssuesQuery(createFakeDevaim()).queryKey,
  };
  const seeded: Record<string, unknown> = Object.fromEntries(
    Object.keys(keys).map((name) => [name, (sources as Record<string, unknown>)[name] ?? { seeded: name }]),
  );
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, seeded[name]);
  return {
    listStale: () =>
      Object.entries(keys)
        .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort(),
    listWritten: () =>
      Object.entries(keys)
        .map(([name, key]) => [name, queryClient.getQueryData(key)])
        .filter(([name, cached]) => !isEqual(cached, seeded[name as string])),
  };
}

function isEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

describe('the queries of the agents', () => {
  it.each([
    { query: 'modelsQuery', method: 'listModels', options: (agents: Gateway) => modelsQuery(agents), args: [false] },
    { query: 'modelProvidersQuery', method: 'listModelProviders', options: (agents: Gateway) => modelProvidersQuery(agents), args: [] },
    { query: 'vertexStatusQuery', method: 'fetchVertexStatus', options: (agents: Gateway) => vertexStatusQuery(agents), args: [] },
    {
      query: 'claudeSubscriptionQuery',
      method: 'fetchClaudeSubscription',
      options: (agents: Gateway) => claudeSubscriptionQuery(agents),
      args: [],
    },
    { query: 'ollamaStatusQuery', method: 'fetchOllamaStatus', options: (agents: Gateway) => ollamaStatusQuery(agents), args: [] },
    { query: 'mcpServersQuery', method: 'listMcpServers', options: (agents: Gateway) => mcpServersQuery(agents), args: [] },
    {
      query: 'recommendedConnectorsQuery',
      method: 'listRecommendedConnectors',
      options: (agents: Gateway) => recommendedConnectorsQuery(agents),
      args: [],
    },
    {
      query: 'projectConnectorsQuery',
      method: 'listConnectors',
      options: (agents: Gateway) => projectConnectorsQuery(agents, 'project-1'),
      args: ['project-1'],
    },
    { query: 'reviewsQuery', method: 'listReviews', options: (agents: Gateway) => reviewsQuery(agents, 'project-1'), args: ['project-1'] },
    { query: 'sessionHistoryQuery', method: 'listSessionHistory', options: (agents: Gateway) => sessionHistoryQuery(agents), args: [] },
  ] as const)('$query reads through $method, with its arguments, each time it is asked for', async ({ method, options, args }) => {
    const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
    const { devaim, queryClient } = setUpAgents({ [method]: answer });

    const read = [await queryClient.query(options(devaim) as never), await queryClient.query(options(devaim) as never)];

    expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
    expect(answer).toHaveBeenLastCalledWith(...args);
  });

  it.each([
    {
      query: 'projectConnectorsQuery',
      method: 'listConnectors',
      key: (agents: Gateway, id: string) => projectConnectorsQuery(agents, id).queryKey,
      read: ({ queryClient, agents }: AgentData, id: string) => queryClient.query(projectConnectorsQuery(agents, id)),
    },
    {
      query: 'reviewsQuery',
      method: 'listReviews',
      key: (agents: Gateway, id: string) => reviewsQuery(agents, id).queryKey,
      read: ({ queryClient, agents }: AgentData, id: string) => queryClient.query(reviewsQuery(agents, id)),
    },
  ] as const)('$query keeps what it reads for each id apart', async ({ method, key, read }) => {
    const { devaim, queryClient, data } = setUpAgents({ [method]: (id: string) => Promise.resolve({ answer: id }) });

    await read(data, 'one');
    await read(data, 'two');

    expect(queryClient.getQueryData(key(devaim, 'one'))).toEqual({ answer: 'one' });
    expect(queryClient.getQueryData(key(devaim, 'two'))).toEqual({ answer: 'two' });
  });
});

describe('the models that OpenCode lists', () => {
  it('are listed once as the window opens, for the first screen that shows them too', async () => {
    const { call: listModels, answers } = answerWhenTold<[boolean], ModelList>();
    const { devaim, queryClient, data } = setUpAgents({ listModels });
    const screen = effectScope();

    prepareModels(data);
    const shown = screen.run(() => useQuery(modelsQuery(devaim), queryClient));
    await vi.waitUntil(() => answers.length > 0);
    answers[0]?.resolve(REFRESHED_MODELS);
    await vi.waitUntil(() => shown?.isSuccess.value);
    screen.stop();

    expect({ calls: listModels.mock.calls, shown: shown?.data.value }).toEqual({ calls: [[false]], shown: REFRESHED_MODELS });
  });

  it('are read again once a refresh ends, so that a model that came meanwhile stays', async () => {
    const refresh = answerWhenTold<[], ModelList>();
    let listed = generateModelList();
    const { devaim, queryClient, data } = setUpAgents({
      listModels: (isRefresh) => (isRefresh ? refresh.call() : Promise.resolve(listed)),
    });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(modelsQuery(devaim), queryClient));
    await vi.waitUntil(() => shown?.isSuccess.value);

    const refreshing = refreshModels(data);
    // Ollama downloaded a model since.
    listed = REFRESHED_MODELS;
    refresh.answers[0]?.resolve(generateModelList());
    await refreshing;
    await vi.waitUntil(() => !shown?.isFetching.value);
    screen.stop();

    expect(shown?.data.value).toEqual(REFRESHED_MODELS);
  });
});

const PROVIDER_CHANGE = { written: 'providers', stale: ['models'] };
const CLAUDE_SUBSCRIPTION_CHANGE = { written: 'claudeSubscription', stale: ['models', 'providers'] };
const CONNECTOR_KEYS = ['mcpServers', 'projectOneConnectors', 'projectTwoConnectors', 'recommendedConnectors'];

const changesWithData = [
  {
    change: 'setProviderEnabled',
    method: 'setProviderEnabled',
    run: (data: AgentData) => setProviderEnabled(data, 'openai', false),
    args: ['openai', false],
    written: 'settings',
    stale: ['models'],
  },
  {
    change: 'logOutOfProvider',
    method: 'logOutOfProvider',
    run: (data: AgentData) => logOutOfProvider(data, 'openai'),
    args: ['openai'],
    ...PROVIDER_CHANGE,
  },
  {
    change: 'saveProviderKey',
    method: 'saveProviderKey',
    run: (data: AgentData) => saveProviderKey(data, 'openai', 'sk-1'),
    args: ['openai', 'sk-1'],
    ...PROVIDER_CHANGE,
  },
  {
    change: 'saveProviderKeyFromClipboard',
    method: 'saveProviderKeyFromClipboard',
    run: (data: AgentData) => saveProviderKeyFromClipboard(data, 'openai'),
    args: ['openai'],
    ...PROVIDER_CHANGE,
  },
  {
    change: 'connectProviderWithApiKey',
    method: 'connectProviderWithApiKey',
    run: (data: AgentData) => connectProviderWithApiKey(data, 'openai', 'sk-1', { region: 'eu' }),
    args: ['openai', 'sk-1', { region: 'eu' }],
    ...PROVIDER_CHANGE,
  },
  {
    change: 'completeProviderOAuthSignIn',
    method: 'completeProviderOAuthSignIn',
    run: (data: AgentData) => completeProviderOAuthSignIn(data, 'attempt-1', 'code-1'),
    args: ['attempt-1', 'code-1'],
    ...PROVIDER_CHANGE,
  },
  { change: 'signInToOpenRouter', method: 'signInToOpenRouter', run: signInToOpenRouter, args: [], ...PROVIDER_CHANGE },
  {
    change: 'connectClaudeSubscription',
    method: 'connectClaudeSubscription',
    run: connectClaudeSubscription,
    args: [],
    ...CLAUDE_SUBSCRIPTION_CHANGE,
  },
  {
    change: 'disconnectClaudeSubscription',
    method: 'disconnectClaudeSubscription',
    run: disconnectClaudeSubscription,
    args: [],
    ...CLAUDE_SUBSCRIPTION_CHANGE,
  },
  {
    change: 'addRecommendedConnector',
    method: 'addRecommendedConnector',
    run: (data: AgentData) => addRecommendedConnector(data, 'github'),
    args: ['github'],
    written: 'recommendedConnectors',
    stale: ['mcpServers', 'projectOneConnectors', 'projectTwoConnectors'],
  },
] as const;

const pollSignIn = (data: AgentData) => pollProviderOAuthSignIn(data, 'attempt-1');
const pullModel = (data: AgentData) => pullOllamaModel(data, 'qwen3-coder:30b');
const deleteModel = (data: AgentData) => deleteOllamaModel(data, 'qwen3-coder:30b');
const addServer = (data: AgentData) => addMcpServer(data, draft);
const updateServer = (data: AgentData) => updateMcpServer(data, 'gitlab', draft);
const deleteServer = (data: AgentData) => deleteMcpServer(data, 'github');
const deleteFirstSession = (data: AgentData) => deleteSession(data, 'session-1', sessionTitle);

const changesWithoutData = [
  ...(['pending', 'expired'] as const).map((status) => ({
    change: 'pollProviderOAuthSignIn' as const,
    method: 'pollProviderOAuthSignIn' as const,
    run: pollSignIn,
    args: ['attempt-1'],
    answer: { status },
    stale: [],
  })),
  {
    change: 'pollProviderOAuthSignIn',
    method: 'pollProviderOAuthSignIn',
    run: pollSignIn,
    args: ['attempt-1'],
    answer: { status: 'failed', message: 'Denied' },
    stale: [],
  },
  {
    change: 'pollProviderOAuthSignIn',
    method: 'pollProviderOAuthSignIn',
    run: pollSignIn,
    args: ['attempt-1'],
    answer: { status: 'complete' },
    stale: ['models', 'providers'],
  },
  {
    change: 'pullOllamaModel',
    method: 'pullOllamaModel',
    run: pullModel,
    args: ['qwen3-coder:30b'],
    answer: 'downloaded',
    stale: ['models', 'ollamaStatus'],
  },
  {
    change: 'pullOllamaModel',
    method: 'pullOllamaModel',
    run: pullModel,
    args: ['qwen3-coder:30b'],
    answer: 'cancelled',
    stale: ['ollamaStatus'],
  },
  {
    change: 'deleteOllamaModel',
    method: 'deleteOllamaModel',
    run: deleteModel,
    args: ['qwen3-coder:30b'],
    answer: true,
    stale: ['models', 'ollamaStatus'],
  },
  { change: 'deleteOllamaModel', method: 'deleteOllamaModel', run: deleteModel, args: ['qwen3-coder:30b'], answer: false, stale: [] },
  { change: 'addMcpServer', method: 'addMcpServer', run: addServer, args: [draft], answer: null, stale: CONNECTOR_KEYS },
  { change: 'addMcpServer', method: 'addMcpServer', run: addServer, args: [draft], answer: problem, stale: [] },
  { change: 'updateMcpServer', method: 'updateMcpServer', run: updateServer, args: ['gitlab', draft], answer: null, stale: CONNECTOR_KEYS },
  { change: 'updateMcpServer', method: 'updateMcpServer', run: updateServer, args: ['gitlab', draft], answer: problem, stale: [] },
  { change: 'deleteMcpServer', method: 'deleteMcpServer', run: deleteServer, args: ['github'], answer: true, stale: CONNECTOR_KEYS },
  { change: 'deleteMcpServer', method: 'deleteMcpServer', run: deleteServer, args: ['github'], answer: false, stale: [] },
  {
    change: 'deleteSession',
    method: 'deleteSession',
    run: deleteFirstSession,
    args: ['session-1', sessionTitle],
    answer: true,
    stale: ['sessions'],
  },
  {
    change: 'deleteSession',
    method: 'deleteSession',
    run: deleteFirstSession,
    args: ['session-1', sessionTitle],
    answer: false,
    stale: [],
  },
] as const;

// What a change that fails marks stale: all it would have written or marked, whatever the main process answered.
const failingChanges = [
  ...changesWithData.map(({ change, method, run, written, stale }) => ({ change, method, run, stale: [written, ...stale] })),
  ...changesWithoutData
    .filter((row, index, rows) => rows.findIndex(({ change }) => change === row.change) === index)
    .map(({ change, method, run }) => ({
      change,
      method,
      run,
      stale: [...new Set(changesWithoutData.filter((row) => row.change === change).flatMap(({ stale }) => stale))],
    })),
];

// The changes that wait for no screen to read the models again, which OpenCode can take seconds to list.
const PROVIDER_CHANGES: readonly string[] = [
  'logOutOfProvider',
  'saveProviderKey',
  'saveProviderKeyFromClipboard',
  'connectProviderWithApiKey',
  'completeProviderOAuthSignIn',
  'signInToOpenRouter',
  'pollProviderOAuthSignIn',
  'connectClaudeSubscription',
  'disconnectClaudeSubscription',
];

// The first screen of a data that a change marks stale and waits for, or undefined when it waits for none.
function findAwaitedScreen({ change, stale }: { change: string; stale: readonly string[] }) {
  return Object.entries(SCREENS).find(([name]) => stale.includes(name) && !(name === 'models' && PROVIDER_CHANGES.includes(change)))?.[1];
}

// A read that answers after a timer: only a change that waits for the screen to read again sees its answer.
function answerLater(answer: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer);
      }, 20);
    });
}

// A screen of each data that a change marks stale, and the call that reads it.
interface Screen {
  isShown(): boolean;
  read(): unknown;
}

function showScreen(query: { isSuccess: { value: boolean }; data: { value: unknown } }): Screen {
  return { isShown: () => query.isSuccess.value, read: () => query.data.value };
}

const SCREENS = {
  models: { method: 'listModels', show: (agents, queryClient) => showScreen(useQuery(modelsQuery(agents), queryClient)) },
  // useQuery(modelProvidersQuery()) is too complex for TypeScript (TS2590): the options are written out.
  providers: {
    method: 'listModelProviders',
    show: (agents, queryClient) =>
      showScreen(useQuery({ queryKey: modelProvidersQuery(agents).queryKey, queryFn: () => agents.listModelProviders() }, queryClient)),
  },
  ollamaStatus: {
    method: 'fetchOllamaStatus',
    show: (agents, queryClient) => showScreen(useQuery(ollamaStatusQuery(agents), queryClient)),
  },
  mcpServers: { method: 'listMcpServers', show: (agents, queryClient) => showScreen(useQuery(mcpServersQuery(agents), queryClient)) },
  recommendedConnectors: {
    method: 'listRecommendedConnectors',
    show: (agents, queryClient) => showScreen(useQuery(recommendedConnectorsQuery(agents), queryClient)),
  },
  sessions: { method: 'listSessionHistory', show: (agents, queryClient) => showScreen(useQuery(sessionHistoryQuery(agents), queryClient)) },
} satisfies Record<string, { method: keyof InvokeApi; show(agents: Gateway, queryClient: QueryClient): Screen }>;

describe('the changes of the agents', () => {
  it.each(changesWithData)(
    '$change writes what $method returns, and marks stale the other data it changes, with no other call',
    async ({ method, run, args, written, stale }) => {
      const { devaim, queryClient, data } = setUpAgents({ [method]: () => Promise.resolve({ answer: method }) });
      const keys = seedEveryKey(queryClient, devaim);

      const returned = await run(data);

      expect(returned).toEqual({ answer: method });
      expect(devaim[method]).toHaveBeenCalledWith(...args);
      expect(keys.listWritten()).toEqual([[written, { answer: method }]]);
      expect(keys.listStale()).toEqual([...stale].sort());
      expect(listCalledMethods(devaim)).toEqual([method]);
    },
  );

  it.each(changesWithoutData)(
    '$change, answered $answer, marks stale only the data it changed, with no other call',
    async ({ method, run, args, answer, stale }) => {
      const { devaim, queryClient, data } = setUpAgents({ [method]: () => Promise.resolve(answer) });
      const keys = seedEveryKey(queryClient, devaim);

      const returned = await run(data);

      expect(returned).toEqual(answer);
      expect(devaim[method]).toHaveBeenCalledWith(...args);
      expect(keys.listWritten()).toEqual([]);
      expect(keys.listStale()).toEqual([...stale].sort());
      expect(listCalledMethods(devaim)).toEqual([method]);
    },
  );

  it.each(failingChanges)(
    '$change marks stale all it would have written or marked when $method fails, and fails the same way',
    async ({ method, run, stale }) => {
      const { devaim, queryClient, data } = setUpAgents({ [method]: () => Promise.reject(new Error('OpenCode stopped')) });
      const keys = seedEveryKey(queryClient, devaim);

      await expect(run(data)).rejects.toThrow('OpenCode stopped');

      expect(keys.listWritten()).toEqual([]);
      expect(keys.listStale()).toEqual([...stale].sort());
    },
  );

  it.each(
    [...changesWithData.map((row) => ({ ...row, answer: { answer: row.method } })), ...changesWithoutData].flatMap((row) => {
      const shown = findAwaitedScreen(row);
      return shown ? [{ ...row, shown }] : [];
    }),
  )('$change has a screen showing what it marks stale read it again before it ends', async ({ method, run, answer, shown }) => {
    const read = vi
      .fn()
      .mockResolvedValueOnce({ read: 'first' })
      .mockImplementationOnce(answerLater({ read: 'second' }));
    const { devaim, queryClient, data } = setUpAgents({ [method]: () => Promise.resolve(answer), [shown.method]: read });
    const screen = effectScope();
    const result = screen.run(() => shown.show(devaim, queryClient));
    try {
      await vi.waitUntil(() => result?.isShown());

      await run(data);

      expect(read).toHaveBeenCalledTimes(2);
      expect(result?.read()).toEqual({ read: 'second' });
    } finally {
      screen.stop();
    }
  });
});

describe('the changes of the providers and of the Claude plan', () => {
  const rows = failingChanges.filter(({ change }) => PROVIDER_CHANGES.includes(change));

  it.each([
    ...rows.map((row) => ({ ...row, end: 'ends', call: () => Promise.resolve({ status: 'complete' }) })),
    ...rows.map((row) => ({ ...row, end: 'fails', call: () => Promise.reject(new Error('OpenCode stopped')) })),
  ])('$change $end before a screen has read the models again', async ({ method, run, call }) => {
    const listModels = vi
      .fn()
      .mockResolvedValueOnce({ read: 'first' })
      .mockReturnValue(new Promise(() => undefined));
    const { devaim, queryClient, data } = setUpAgents({ [method]: call, listModels });
    const screen = effectScope();
    const result = screen.run(() => SCREENS.models.show(devaim, queryClient));
    try {
      await vi.waitUntil(() => result?.isShown());

      await run(data).catch(() => undefined);

      expect(listModels).toHaveBeenCalledTimes(2);
    } finally {
      screen.stop();
    }
  });
});

describe('the changes of the agents that fail', () => {
  it.each(
    failingChanges.flatMap((row) => {
      const shown = findAwaitedScreen(row);
      return shown ? [{ ...row, shown }] : [];
    }),
  )('$change has a screen showing what it marks stale read it again before it fails', async ({ method, run, shown }) => {
    const read = vi
      .fn()
      .mockResolvedValueOnce({ read: 'first' })
      .mockImplementationOnce(answerLater({ read: 'second' }));
    const { devaim, queryClient, data } = setUpAgents({
      [method]: () => Promise.reject(new Error('OpenCode stopped')),
      [shown.method]: read,
    });
    const screen = effectScope();
    const result = screen.run(() => shown.show(devaim, queryClient));
    try {
      await vi.waitUntil(() => result?.isShown());

      await expect(run(data)).rejects.toThrow('OpenCode stopped');

      expect(read).toHaveBeenCalledTimes(2);
      expect(result?.read()).toEqual({ read: 'second' });
    } finally {
      screen.stop();
    }
  });
});

describe('the agents data that a change of another context changes', () => {
  it.each([
    { data: 'the history', mark: markSessionHistoryStale, stale: ['sessions'] },
    {
      data: 'the models',
      mark: (queryClient: QueryClient) => {
        markModelsStale(queryClient);
        return Promise.resolve();
      },
      stale: ['models'],
    },
    { data: 'the reviews of every project', mark: markReviewsStale, stale: ['projectTwoReviews', 'reviews'] },
    {
      data: 'the connectors',
      mark: markConnectorsStale,
      stale: ['mcpServers', 'projectOneConnectors', 'projectTwoConnectors', 'recommendedConnectors'],
    },
  ])('marks $data stale alone, with no call', async ({ mark, stale }) => {
    const { devaim, queryClient } = setUpAgents();
    const keys = seedEveryKey(queryClient, devaim);

    await mark(queryClient);

    expect(keys.listStale()).toEqual(stale);
    expect(listCalledMethods(devaim)).toEqual([]);
  });
});

describe('the status of Ollama, which Settings → Local models reads again each time it is shown', () => {
  it('marks it stale alone, with no call, while no screen shows it', async () => {
    const { devaim, queryClient } = setUpAgents();
    const keys = seedEveryKey(queryClient, devaim);

    await readOllamaStatusAgain(queryClient);

    expect(keys.listStale()).toEqual(['ollamaStatus']);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('reads it again for a screen showing it, and waits for the read', async () => {
    const stopped = { isInstalled: true, isRunning: false, models: [], pullingModels: [] };
    const fetchOllamaStatus = vi
      .fn()
      .mockResolvedValueOnce(stopped)
      .mockResolvedValue({ ...stopped, isRunning: true });
    const { devaim, queryClient } = setUpAgents({ fetchOllamaStatus });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(ollamaStatusQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await readOllamaStatusAgain(queryClient);

      expect({ reads: fetchOllamaStatus.mock.calls.length, isRunning: shown?.data.value?.isRunning }).toEqual({
        reads: 2,
        isRunning: true,
      });
    } finally {
      screen.stop();
    }
  });
});

describe('Vertex AI, the Claude plan and the providers, which Settings → Model providers reads again each time it is shown', () => {
  it('marks them stale alone, with no call, while no screen shows them', async () => {
    const { devaim, queryClient } = setUpAgents();
    const keys = seedEveryKey(queryClient, devaim);

    await readModelProvidersAgain(queryClient);

    expect(keys.listStale()).toEqual(['claudeSubscription', 'providers', 'vertexStatus']);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('reads them again for a screen showing them, and waits for each read', async () => {
    const vertex = { isGcloudInstalled: true, isSignedIn: false, projectId: '', location: 'us-east5' };
    const fetchVertexStatus = vi
      .fn()
      .mockResolvedValueOnce(vertex)
      .mockResolvedValue({ ...vertex, isSignedIn: true });
    const listModelProviders = vi
      .fn()
      .mockResolvedValueOnce({ providers: [], warning: null })
      .mockResolvedValue({ providers: [], warning: rawText('OpenCode did not answer') });
    const fetchClaudeSubscription = vi
      .fn()
      .mockResolvedValueOnce(generateClaudeSubscription())
      .mockResolvedValue(generateClaudeSubscription({ state: 'connected' }));
    const { devaim, queryClient } = setUpAgents({ fetchVertexStatus, listModelProviders, fetchClaudeSubscription });
    const screen = effectScope();
    const shown = screen.run(() => ({
      vertex: useQuery(vertexStatusQuery(devaim), queryClient),
      providers: useQuery({ queryKey: modelProvidersQuery(devaim).queryKey, queryFn: () => devaim.listModelProviders() }, queryClient),
      claude: useQuery(
        { queryKey: claudeSubscriptionQuery(devaim).queryKey, queryFn: () => devaim.fetchClaudeSubscription() },
        queryClient,
      ),
    }));
    try {
      await vi.waitUntil(() => shown?.vertex.isSuccess.value && shown.providers.isSuccess.value && shown.claude.isSuccess.value);

      await readModelProvidersAgain(queryClient);

      expect({
        reads: [fetchVertexStatus, listModelProviders, fetchClaudeSubscription].map((read) => read.mock.calls.length),
        isSignedIn: shown?.vertex.data.value?.isSignedIn,
        warning: shown?.providers.data.value?.warning,
        state: shown?.claude.data.value?.state,
      }).toEqual({ reads: [2, 2, 2], isSignedIn: true, warning: rawText('OpenCode did not answer'), state: 'connected' });
    } finally {
      screen.stop();
    }
  });
});

const REFRESHED_MODELS = generateModelList({ models: [generateModelInfo()] });

describe('a read of the providers, of the Claude plan or of the recommended connectors that started before a change and ends after it', () => {
  it.each([
    {
      data: 'the providers a sign-out answers',
      key: (devaim: FakeDevaim) => modelProvidersQuery(devaim).queryKey,
      read: 'listModelProviders',
      before: { providers: [], warning: rawText('Signed in') },
      answer: { providers: [], warning: rawText('Signed out') },
      change: (data: AgentData) => logOutOfProvider(data, 'openai'),
      calls: { logOutOfProvider: () => Promise.resolve({ providers: [], warning: rawText('Signed out') }) },
    },
    {
      data: 'the Claude plan a connection answers',
      key: (devaim: FakeDevaim) => claudeSubscriptionQuery(devaim).queryKey,
      read: 'fetchClaudeSubscription',
      before: generateClaudeSubscription({ isConnecting: true }),
      answer: generateClaudeSubscription({ state: 'connected', canDisconnect: true }),
      change: (data: AgentData) => connectClaudeSubscription(data),
      calls: { connectClaudeSubscription: () => Promise.resolve(generateClaudeSubscription({ state: 'connected', canDisconnect: true })) },
    },
    {
      data: 'the recommended connectors an add answers',
      key: (devaim: FakeDevaim) => recommendedConnectorsQuery(devaim).queryKey,
      read: 'listRecommendedConnectors',
      before: generateRecommendedConnectors(),
      answer: generateRecommendedConnectors({ isChromeAdded: true }),
      change: (data: AgentData) => addRecommendedConnector(data, 'chrome-devtools'),
      calls: {
        addRecommendedConnector: () => Promise.resolve(generateRecommendedConnectors({ isChromeAdded: true })),
        listMcpServers: () => Promise.resolve([]),
      },
    },
  ] as const)('keeps $data, as the read is cancelled', async ({ key, read, before, answer, change, calls }) => {
    const reads = answerWhenTold<[], unknown>();
    const { devaim, queryClient } = setUpAgents({ [read]: reads.call, ...calls } as Partial<InvokeApi>);
    const queryKey = key(devaim);
    const screen = effectScope();
    const shown = screen.run(() => useQuery({ queryKey, queryFn: () => reads.call() }, queryClient));
    try {
      await vi.waitUntil(() => reads.answers.length === 1);
      reads.answers[0]?.resolve(before);
      await vi.waitUntil(() => shown?.isSuccess.value);
      void queryClient.invalidateQueries({ queryKey });
      await vi.waitUntil(() => reads.answers.length === 2);

      await change({ queryClient, agents: devaim });
      reads.answers[1]?.resolve(before);
      await vi.waitUntil(() => !shown?.isFetching.value);

      expect({ cached: queryClient.getQueryData(queryKey), shown: shown?.data.value }).toEqual({ cached: answer, shown: answer });
    } finally {
      screen.stop();
    }
  });

  it('cancels the read of the data it answers only, and lets the read of other data end, such as Vertex AI', async () => {
    const vertexReads = answerWhenTold<[], VertexStatus>();
    const { devaim, queryClient } = setUpAgents({
      fetchVertexStatus: vertexReads.call,
      logOutOfProvider: () => Promise.resolve({ providers: [], warning: null }),
    });
    const before = { isGcloudInstalled: true, isSignedIn: false, projectId: '', location: 'us-east5' };
    const screen = effectScope();
    const shown = screen.run(() => useQuery(vertexStatusQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => vertexReads.answers.length === 1);
      vertexReads.answers[0]?.resolve(before);
      await vi.waitUntil(() => shown?.isSuccess.value);
      void queryClient.invalidateQueries({ queryKey: vertexStatusQuery(devaim).queryKey });
      await vi.waitUntil(() => vertexReads.answers.length === 2);

      await logOutOfProvider({ queryClient, agents: devaim }, 'openai');
      vertexReads.answers[1]?.resolve({ ...before, isSignedIn: true });
      await vi.waitUntil(() => !shown?.isFetching.value);

      expect(shown?.data.value?.isSignedIn).toBe(true);
    } finally {
      screen.stop();
    }
  });
});

describe('the history of the sessions, which only the History reads', () => {
  it.each([
    {
      label: 'marks it stale without reading it, for a screen showing it, as a change of another context does',
      mark: markSessionHistoryStale,
      reads: 1,
    },
    {
      label: 'reads it again for a screen showing it, as the settings view does each time it shows the History',
      mark: readSessionHistoryAgain,
      reads: 2,
    },
  ])('$label', async ({ mark, reads }) => {
    const listSessionHistory = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([generateSessionSummary()]);
    const { devaim, queryClient } = setUpAgents({ listSessionHistory });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(sessionHistoryQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await mark(queryClient);

      expect({
        reads: listSessionHistory.mock.calls.length,
        isStale: queryClient.getQueryState(sessionHistoryQuery(devaim).queryKey)?.isInvalidated,
      }).toEqual({
        reads,
        isStale: reads === 1,
      });
    } finally {
      screen.stop();
    }
  });
});

describe('the MCP servers and the recommended connectors, which Settings → Connectors reads again each time it is shown', () => {
  it('marks them stale alone, with no call, while no screen shows them', async () => {
    const { devaim, queryClient } = setUpAgents();
    const keys = seedEveryKey(queryClient, devaim);

    await readConnectorsAgain(queryClient);

    expect(keys.listStale()).toEqual(['mcpServers', 'recommendedConnectors']);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it.each([
    {
      label: 'marks them stale without reading them, for a screen showing them, as a change of another context does',
      mark: markConnectorsStale,
      reads: 1,
    },
    {
      label: 'reads them again for a screen showing them, and waits for the reads, as the settings view does each time it shows Connectors',
      mark: readConnectorsAgain,
      reads: 2,
    },
  ])('$label', async ({ mark, reads }) => {
    const listMcpServers = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([generateMcpServer()]);
    const listRecommendedConnectors = vi
      .fn()
      .mockResolvedValueOnce(generateRecommendedConnectors())
      .mockResolvedValue(generateRecommendedConnectors({ isChromeAdded: true }));
    const { devaim, queryClient } = setUpAgents({ listMcpServers, listRecommendedConnectors });
    const screen = effectScope();
    const shown = screen.run(() => [
      useQuery(mcpServersQuery(devaim), queryClient),
      useQuery(recommendedConnectorsQuery(devaim), queryClient),
    ]);
    try {
      await vi.waitUntil(() => shown?.every((query) => query.isSuccess.value));

      await mark(queryClient);

      expect({
        reads: [listMcpServers.mock.calls.length, listRecommendedConnectors.mock.calls.length],
        isStale: [mcpServersQuery(devaim).queryKey, recommendedConnectorsQuery(devaim).queryKey].map(
          (queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated,
        ),
      }).toEqual({ reads: [reads, reads], isStale: [reads === 1, reads === 1] });
    } finally {
      screen.stop();
    }
  });
});

describe('the connectors of a project, which a change of another context marks stale', () => {
  it('reads them again for a screen showing them, and waits for the read', async () => {
    const listConnectors = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockImplementation(answerLater([{ id: 'cli:gh' }]));
    const { devaim, queryClient } = setUpAgents({ listConnectors });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(projectConnectorsQuery(devaim, 'project-1'), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await markConnectorsStale(queryClient);

      expect({ reads: listConnectors.mock.calls.length, connectors: shown?.data.value }).toEqual({
        reads: 2,
        connectors: [{ id: 'cli:gh' }],
      });
    } finally {
      screen.stop();
    }
  });
});

describe('the agents data that the settings, the accounts and the projects decide', () => {
  const repository = generateRepository();
  const settings = generateSettings();
  const accounts = generateAccounts();
  const projects = [generateProject({ id: 'project-1' }), generateProject({ id: 'project-2' })];

  function setUpWatcher(before: Project[] = projects) {
    const { devaim, queryClient } = setUpAgents();
    const keys = seedEveryKey(queryClient, devaim, { settings, accounts, projects: before });
    const disconnect = connectAgents({ queryClient, settings: devaim, projects: devaim });
    return { devaim, queryClient, keys, disconnect };
  }

  it.each([
    { field: 'areFreeModelsEnabled', value: true, stale: ['models'] },
    { field: 'disabledProviderIds', value: ['openai'], stale: ['models'] },
    { field: 'vertexProjectId', value: 'acme-ai', stale: ['models', 'providers', 'vertexStatus'] },
    { field: 'vertexLocation', value: 'europe-west1', stale: ['models', 'vertexStatus'] },
    {
      field: 'repoPath',
      value: '/repositories/other',
      stale: ['mcpServers', 'projectOneConnectors', 'projectTwoConnectors', 'recommendedConnectors', 'sessions'],
    },
    { field: 'defaultRepositoryId', value: repository.id, stale: ['projectOneConnectors', 'projectTwoConnectors'] },
    { field: 'repositories', value: [...settings.repositories, repository], stale: ['projectOneConnectors', 'projectTwoConnectors'] },
  ] as const)('marks stale what the main process reads from $field when it changes, with no call', ({ field, value, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    writeSettings(queryClient, { ...settings, [field]: value });
    disconnect();

    expect(keys.listStale()).toEqual(stale);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('reads the status of Vertex AI once for a screen showing it, when its project and its region change together', async () => {
    const { devaim, queryClient, disconnect } = setUpWatcher();
    const fetchVertexStatus = vi
      .fn()
      .mockResolvedValue({ isGcloudInstalled: true, isSignedIn: true, projectId: 'acme-ai', location: 'europe-west1' });
    devaim.fetchVertexStatus.mockImplementation(fetchVertexStatus);
    queryClient.removeQueries({ queryKey: vertexStatusQuery(devaim).queryKey });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(vertexStatusQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      writeSettings(queryClient, { ...settings, vertexProjectId: 'acme-ai', vertexLocation: 'europe-west1' });
      await vi.waitUntil(() => !shown?.isFetching.value);

      expect(fetchVertexStatus).toHaveBeenCalledTimes(2);
    } finally {
      screen.stop();
      disconnect();
    }
  });

  it('marks nothing when every other field of the settings changes', () => {
    const { queryClient, keys, disconnect } = setUpWatcher();
    const read: Array<keyof Settings> = [
      'areFreeModelsEnabled',
      'disabledProviderIds',
      'vertexProjectId',
      'vertexLocation',
      'repoPath',
      'repositories',
      'defaultRepositoryId',
    ];

    writeSettings(queryClient, changeSettingsExcept(settings, read));
    disconnect();

    expect(keys.listStale()).toEqual([]);
  });

  it('keeps comparing with the last settings once they are marked stale', async () => {
    const { queryClient, keys, disconnect } = setUpWatcher();

    await markSettingsStale(queryClient);
    writeSettings(queryClient, { ...settings, areFreeModelsEnabled: !settings.areFreeModelsEnabled });
    disconnect();

    expect(keys.listStale()).toEqual(['models']);
  });

  it.each([
    {
      change: 'Claude Code signed out',
      accounts: { ...accounts, claudeCode: { isInstalled: true, isLoggedIn: false } },
      stale: ['claudeSubscription'],
    },
    { change: 'GitHub signed out', accounts: { ...accounts, github: { isInstalled: true, isLoggedIn: false } }, stale: [] },
    {
      change: 'Google Cloud CLI installed',
      accounts: { ...accounts, googleCloud: { isInstalled: true, accounts: [] } },
      stale: ['vertexStatus'],
    },
  ])('marks stale what the main process reads from the same tool as the accounts: $change', ({ accounts: changed, stale }) => {
    const { queryClient, keys, disconnect } = setUpWatcher();

    queryClient.setQueryData(accountsQuery(createFakeDevaim()).queryKey, changed);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
  });

  const [first, second] = projects as [Project, Project];
  it.each([
    // The project says which connectors are off: OpenCode does not list them again.
    { change: 'connectors turned off', after: [{ ...first, disabledConnectors: ['github'] }, second], stale: [] },
    {
      change: 'worktree moved',
      after: [{ ...first, worktreePath: '/worktrees/moved' }, second],
      stale: ['projectOneConnectors', 'reviews', 'sessions'],
    },
    { change: 'repository changed', after: [first, { ...second, repositoryId: repository.id }], stale: ['projectTwoConnectors'] },
    { change: 'issue renamed', after: [{ ...first, issue: { ...first.issue, title: 'Another title' } }, second], stale: ['sessions'] },
    { change: 'status changed', after: [{ ...first, status: 'setup-failed' as const }, second], stale: [] },
    { change: 'project added', before: [first], after: [second, first], stale: ['sessions'] },
    { change: 'project deleted', after: [second], stale: ['sessions'] },
  ])(
    'marks stale the connectors and the reviews of the project that changed, and the history it names: $change',
    ({ before, after, stale }) => {
      const { queryClient, keys, disconnect } = setUpWatcher(before);

      queryClient.setQueryData(projectsQuery(createFakeDevaim()).queryKey, after);
      disconnect();

      expect(keys.listStale()).toEqual(stale);
    },
  );

  const changeRepository = (queryClient: QueryClient) => {
    writeSettings(queryClient, { ...settings, repoPath: '/repositories/other' });
  };
  const addProject = (queryClient: QueryClient) => {
    queryClient.setQueryData(projectsQuery(createFakeDevaim()).queryKey, [...projects, generateProject()]);
  };
  it.each([
    { data: 'the MCP servers', screen: SCREENS.mcpServers, change: 'the repository changes', run: changeRepository },
    { data: 'the recommended connectors', screen: SCREENS.recommendedConnectors, change: 'the repository changes', run: changeRepository },
    { data: 'the history', screen: SCREENS.sessions, change: 'the repository changes', run: changeRepository },
    { data: 'the history', screen: SCREENS.sessions, change: 'a project is added', run: addProject },
  ])('has the section of Settings that shows $data, mounted while hidden, read nothing when $change', async ({ screen, run }) => {
    const { devaim, queryClient } = setUpAgents({ [screen.method]: () => Promise.resolve([]) });
    writeSettings(queryClient, settings);
    queryClient.setQueryData(projectsQuery(devaim).queryKey, projects);
    const disconnect = connectAgents({ queryClient, settings: devaim, projects: devaim });
    const scope = effectScope();
    const shown = scope.run(() => screen.show(devaim, queryClient));
    try {
      await vi.waitUntil(() => shown?.isShown());

      run(queryClient);
      // Vue Query starts the read of a mark on the next tick.
      await nextTick();

      expect({ reads: devaim[screen.method].mock.calls.length, isFetching: queryClient.isFetching() }).toEqual({ reads: 1, isFetching: 0 });
    } finally {
      scope.stop();
      disconnect();
    }
  });

  it('marks stale what settingsUpdated changes, as for a change of the window', () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();
    const stopSettings = connectSettings({ queryClient, settings: devaim });

    devaim.emit('settingsUpdated', { ...settings, areFreeModelsEnabled: true });
    stopSettings();
    disconnect();

    expect(keys.listStale()).toEqual(['models']);
  });

  it('marks nothing when the settings are first written, nor once it is disconnected', () => {
    const { devaim, queryClient } = setUpAgents();
    const keys = seedEveryKey(queryClient, devaim, { accounts, projects });
    queryClient.removeQueries({ queryKey: settingsQuery(devaim).queryKey });
    const disconnect = connectAgents({ queryClient, settings: devaim, projects: devaim });

    writeSettings(queryClient, settings);
    disconnect();
    writeSettings(queryClient, { ...settings, areFreeModelsEnabled: true, repoPath: '/repositories/other' });
    queryClient.setQueryData(accountsQuery(devaim).queryKey, { ...accounts, claudeCode: { isInstalled: false, isLoggedIn: false } });
    queryClient.setQueryData(projectsQuery(devaim).queryKey, [
      { ...first, worktreePath: '/worktrees/moved', issue: { ...first.issue, title: 'Another title' } },
    ]);

    expect(keys.listStale()).toEqual([]);
  });
});

const startedTerminal = { sessionId: 'project-1:review:functional-review', launchId: 3, replay: '$ ' };

function setUpTerminals(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: AgentTerminalData = { queryClient, terminals: devaim };
  const keys: Record<string, QueryKey> = {
    sessions: sessionHistoryQuery(devaim).queryKey,
    models: modelsQuery(devaim).queryKey,
    reviews: reviewsQuery(devaim, 'project-1').queryKey,
    projects: projectsQuery(devaim).queryKey,
  };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, { seeded: name });
  const listStale = () =>
    Object.entries(keys)
      .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
      .map(([name]) => name)
      .sort();
  return { devaim, queryClient, data, listStale };
}

function requestTerminal(kind: string): TerminalStartRequest {
  return { projectId: kind.includes('install') ? null : 'project-1', kind, cols: 80, rows: 24 };
}

const AGENT_KINDS = ['review:functional-review'];
const OTHER_KINDS = ['shell', 'setup', 'claude-install', 'mcp-auth:github'];

describe('trackAgentStart', () => {
  it.each([
    { start: 'succeeds', open: () => Promise.resolve('opened'), outcome: 'opened' },
    { start: 'fails', open: () => Promise.reject(new Error('No model can be used')), outcome: 'No model can be used' },
  ])('marks the history and the models stale when the start $start, and answers the same', async ({ open, outcome }) => {
    const { data, listStale } = setUpTerminals();

    const answer = await trackAgentStart(data.queryClient, open).catch((error: unknown) => (error as Error).message);

    expect({ answer, stale: listStale() }).toEqual({ answer: outcome, stale: ['models', 'sessions'] });
  });
});

describe('starting a terminal', () => {
  it.each([...AGENT_KINDS.map((kind) => ({ kind, stale: ['models', 'sessions'] })), ...OTHER_KINDS.map((kind) => ({ kind, stale: [] }))])(
    'returns what startTerminal answers, and marks the history and the models stale when it starts an agent, with no other call: $kind',
    async ({ kind, stale }) => {
      const { devaim, data, listStale } = setUpTerminals({ startTerminal: () => Promise.resolve(startedTerminal) });

      const result = await startTerminal(data, requestTerminal(kind));

      expect(result).toEqual(startedTerminal);
      expect(devaim.startTerminal).toHaveBeenCalledWith(requestTerminal(kind));
      expect(listStale()).toEqual(stale);
      expect(listCalledMethods(devaim)).toEqual(['startTerminal']);
    },
  );

  it.each([...AGENT_KINDS.map((kind) => ({ kind, stale: ['models', 'sessions'] })), ...OTHER_KINDS.map((kind) => ({ kind, stale: [] }))])(
    'marks the history and the models stale when starting an agent fails, and fails the same way: $kind',
    async ({ kind, stale }) => {
      const { data, listStale } = setUpTerminals({ startTerminal: () => Promise.reject(new Error('No model can be used')) });

      await expect(startTerminal(data, requestTerminal(kind))).rejects.toThrow('No model can be used');

      expect(listStale()).toEqual(stale);
    },
  );

  it.each([
    { start: 'succeeds', call: () => Promise.resolve(startedTerminal) },
    { start: 'fails', call: () => Promise.reject(new Error('No model can be used')) },
  ])('has a screen showing the models read them again, without waiting for them, when starting an agent $start', async ({ call }) => {
    const { call: listModels, answers } = answerWhenTold<[boolean], ModelList>();
    const { devaim, queryClient, data } = setUpTerminals({ startTerminal: call, listModels });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(modelsQuery(devaim), queryClient));
    try {
      answers[0]?.resolve(generateModelList());
      await vi.waitUntil(() => shown?.isSuccess.value);

      await startTerminal(data, requestTerminal('review:functional-review')).catch(() => null);

      expect({ reads: listModels.mock.calls.length, isReading: shown?.isFetching.value }).toEqual({ reads: 2, isReading: true });
    } finally {
      screen.stop();
    }
  });

  // Only the History reads the history, each time it is shown: starting an agent waits for no read of the sessions,
  // even while the History stays mounted, hidden, after it was shown.
  it.each([
    { start: 'succeeds', call: () => Promise.resolve(startedTerminal) },
    { start: 'fails', call: () => Promise.reject(new Error('No model can be used')) },
  ])('leaves a screen showing the history stale, unread, when starting an agent $start', async ({ call }) => {
    const { call: listSessionHistory, answers } = answerWhenTold<[], SessionSummary[]>();
    const { devaim, queryClient, data } = setUpTerminals({ startTerminal: call, listSessionHistory });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(sessionHistoryQuery(devaim), queryClient));
    try {
      answers[0]?.resolve([]);
      await vi.waitUntil(() => shown?.isSuccess.value);

      await startTerminal(data, requestTerminal('review:functional-review')).catch(() => null);

      expect({ reads: listSessionHistory.mock.calls.length, isStale: shown?.isStale.value }).toEqual({ reads: 1, isStale: true });
    } finally {
      screen.stop();
    }
  });
});
