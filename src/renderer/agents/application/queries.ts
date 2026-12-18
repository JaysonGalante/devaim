import { type DataTag, type QueryClient, type QueryKey, hashKey, queryOptions } from '@tanstack/vue-query';
import { type ProjectGateway, projectsQuery } from '#renderer/projects/index.ts';
import { type SettingsGateway, accountsQuery, markSettingsStale, settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import type {
  ClaudeSubscriptionSetup,
  ConnectorSummary,
  McpServerDraft,
  McpServerDraftProblem,
  McpServerSummary,
  ModelList,
  ModelProviderList,
  OllamaStatus,
  Project,
  ProviderOAuthStatus,
  ProviderSignInMethod,
  PullResult,
  RecommendedConnectorSummary,
  ReviewSummary,
  SessionSummary,
  Settings,
  VertexStatus,
} from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';
import type { AgentGateway } from './ports.ts';

export interface AgentData {
  queryClient: QueryClient;
  agents: AgentGateway;
}

// What connectAgents() watches: the agents data depends on the settings, the accounts and the projects.
export interface AgentSources {
  queryClient: QueryClient;
  settings: SettingsGateway;
  projects: ProjectGateway;
}

const MODELS_KEY = ['agents', 'models'] as const;
const PROVIDERS_KEY = ['agents', 'providers'] as const;
const VERTEX_STATUS_KEY = ['agents', 'vertex-status'] as const;
const CLAUDE_SUBSCRIPTION_KEY = ['agents', 'claude-subscription'] as const;
const OLLAMA_STATUS_KEY = ['agents', 'ollama-status'] as const;
const MCP_SERVERS_KEY = ['agents', 'mcp-servers'] as const;
const RECOMMENDED_CONNECTORS_KEY = ['agents', 'recommended-connectors'] as const;
const PROJECT_CONNECTORS_KEY = ['agents', 'project-connectors'] as const;
const SESSIONS_KEY = ['agents', 'sessions'] as const;
// Adding, changing or removing an MCP server changes the servers, which recommended connectors are added, and the
// connectors of every project.
const CONNECTOR_KEYS = [MCP_SERVERS_KEY, RECOMMENDED_CONNECTORS_KEY, PROJECT_CONNECTORS_KEY];
const PROVIDER_KEYS = [PROVIDERS_KEY, MODELS_KEY];
const CLAUDE_SUBSCRIPTION_KEYS = [CLAUDE_SUBSCRIPTION_KEY, PROVIDERS_KEY, MODELS_KEY];
const OLLAMA_KEYS = [OLLAMA_STATUS_KEY, MODELS_KEY];
// The agents data the main process reads from each field of the settings.
const SETTINGS_DEPENDENTS: ReadonlyArray<{ fields: ReadonlyArray<keyof Settings>; keys: readonly QueryKey[] }> = [
  { fields: ['areFreeModelsEnabled', 'disabledProviderIds'], keys: [MODELS_KEY] },
  { fields: ['vertexProjectId'], keys: [PROVIDERS_KEY, VERTEX_STATUS_KEY] },
  { fields: ['vertexLocation'], keys: [VERTEX_STATUS_KEY] },
  { fields: ['repoPath'], keys: [MCP_SERVERS_KEY, RECOMMENDED_CONNECTORS_KEY, SESSIONS_KEY] },
  { fields: ['repoPath', 'repositories', 'defaultRepositoryId'], keys: [PROJECT_CONNECTORS_KEY] },
];

function buildProjectConnectorsKey(projectId: string) {
  return [...PROJECT_CONNECTORS_KEY, projectId] as const;
}

function buildReviewsKey(projectId: string) {
  return ['agents', 'reviews', projectId] as const;
}

// Each is read again each time it is asked for: the main process reads it from OpenCode, Claude Code, Ollama or the
// Google Cloud CLI, which change outside devaim.

// The models of the providers turned on. The main process keeps what OpenCode listed until a sign-in, a key, the
// providers turned off, the free models or the local models change: refreshModels() has OpenCode list them again.
export function modelsQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: MODELS_KEY, queryFn: () => agents.listModels(false) });
}

export function modelProvidersQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: PROVIDERS_KEY, queryFn: () => agents.listModelProviders() });
}

export function vertexStatusQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: VERTEX_STATUS_KEY, queryFn: () => agents.fetchVertexStatus() });
}

export function claudeSubscriptionQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: CLAUDE_SUBSCRIPTION_KEY, queryFn: () => agents.fetchClaudeSubscription() });
}

export function providerSignInMethodsQuery(agents: AgentGateway, providerId: string) {
  return queryOptions({
    queryKey: ['agents', 'sign-in-methods', providerId] as const,
    queryFn: () => agents.fetchProviderSignInMethods(providerId),
  });
}

export function ollamaStatusQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: OLLAMA_STATUS_KEY, queryFn: () => agents.fetchOllamaStatus() });
}

export function mcpServersQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: MCP_SERVERS_KEY, queryFn: () => agents.listMcpServers() });
}

export function recommendedConnectorsQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: RECOMMENDED_CONNECTORS_KEY, queryFn: () => agents.listRecommendedConnectors() });
}

export function projectConnectorsQuery(agents: AgentGateway, projectId: string) {
  return queryOptions({ queryKey: buildProjectConnectorsKey(projectId), queryFn: () => agents.listConnectors(projectId) });
}

export function reviewsQuery(agents: AgentGateway, projectId: string) {
  return queryOptions({ queryKey: buildReviewsKey(projectId), queryFn: () => agents.listReviews(projectId) });
}

export function sessionHistoryQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: SESSIONS_KEY, queryFn: () => agents.listSessionHistory() });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.

export async function readModels({ queryClient, agents }: AgentData): Promise<ModelList> {
  return write(queryClient, modelsQuery(agents).queryKey, await agents.listModels(false));
}

export async function refreshModels({ queryClient, agents }: AgentData): Promise<ModelList> {
  return write(queryClient, modelsQuery(agents).queryKey, await agents.listModels(true));
}

export async function readModelProviders({ queryClient, agents }: AgentData): Promise<ModelProviderList> {
  return write(queryClient, modelProvidersQuery(agents).queryKey, await agents.listModelProviders());
}

export async function readVertexStatus({ queryClient, agents }: AgentData): Promise<VertexStatus> {
  return write(queryClient, vertexStatusQuery(agents).queryKey, await agents.fetchVertexStatus());
}

export async function readClaudeSubscription({ queryClient, agents }: AgentData): Promise<ClaudeSubscriptionSetup> {
  return write(queryClient, claudeSubscriptionQuery(agents).queryKey, await agents.fetchClaudeSubscription());
}

export async function readProviderSignInMethods({ queryClient, agents }: AgentData, providerId: string): Promise<ProviderSignInMethod[]> {
  return write(queryClient, providerSignInMethodsQuery(agents, providerId).queryKey, await agents.fetchProviderSignInMethods(providerId));
}

export async function readOllamaStatus({ queryClient, agents }: AgentData): Promise<OllamaStatus> {
  return write(queryClient, ollamaStatusQuery(agents).queryKey, await agents.fetchOllamaStatus());
}

export async function readMcpServers({ queryClient, agents }: AgentData): Promise<McpServerSummary[]> {
  return write(queryClient, mcpServersQuery(agents).queryKey, await agents.listMcpServers());
}

export async function readRecommendedConnectors({ queryClient, agents }: AgentData): Promise<RecommendedConnectorSummary[]> {
  return write(queryClient, recommendedConnectorsQuery(agents).queryKey, await agents.listRecommendedConnectors());
}

export async function readProjectConnectors({ queryClient, agents }: AgentData, projectId: string): Promise<ConnectorSummary[]> {
  return write(queryClient, projectConnectorsQuery(agents, projectId).queryKey, await agents.listConnectors(projectId));
}

export async function readReviews({ queryClient, agents }: AgentData, projectId: string): Promise<ReviewSummary[]> {
  return write(queryClient, reviewsQuery(agents, projectId).queryKey, await agents.listReviews(projectId));
}

export async function readSessionHistory({ queryClient, agents }: AgentData): Promise<SessionSummary[]> {
  return write(queryClient, sessionHistoryQuery(agents).queryKey, await agents.listSessionHistory());
}

// Marks stale the agents data that a change of the settings, of the accounts or of a project changes, whether a change
// of the window, an event of the main process or a read brought it, until the returned function is called.
export function connectAgents({ queryClient, settings, projects }: AgentSources): () => void {
  const stops = [
    watchData(queryClient, settingsQuery(settings).queryKey, findSettingsDependents),
    watchData(queryClient, accountsQuery(settings).queryKey, (previous, next) => [
      ...(isSame(previous.claudeCode, next.claudeCode) ? [] : [CLAUDE_SUBSCRIPTION_KEY]),
      ...(previous.googleCloud.isInstalled === next.googleCloud.isInstalled ? [] : [VERTEX_STATUS_KEY]),
    ]),
    watchData(queryClient, projectsQuery(projects).queryKey, findProjectsDependents),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

// Each change writes what the main process returns, and marks stale the other data it changes, so that a screen
// showing that data reads it again. A change that the main process answers it did not make (the user did not confirm,
// the draft has a problem) leaves the cache as it was. A change that fails marks stale all it would have written or
// marked, as the main process can fail after changing part of it: a Claude plan that cannot connect records its
// problem, a download that fails leaves the downloads.

export async function setProviderEnabled({ queryClient, agents }: AgentData, providerId: string, isEnabled: boolean): Promise<Settings> {
  const answer = await runChange(
    () => agents.setProviderEnabled(providerId, isEnabled),
    () => Promise.all([markSettingsStale(queryClient), markStale(queryClient, [MODELS_KEY])]),
  );
  const settings = writeSettings(queryClient, answer);
  await markStale(queryClient, [MODELS_KEY]);
  return settings;
}

export function logOutOfProvider(data: AgentData, providerId: string): Promise<ModelProviderList> {
  return changeProviders(data, () => data.agents.logOutOfProvider(providerId));
}

export function saveProviderKey(data: AgentData, providerId: string, key: string): Promise<ModelProviderList> {
  return changeProviders(data, () => data.agents.saveProviderKey(providerId, key));
}

export function saveProviderKeyFromClipboard(data: AgentData, providerId: string): Promise<ModelProviderList> {
  return changeProviders(data, () => data.agents.saveProviderKeyFromClipboard(providerId));
}

export function connectProviderWithApiKey(
  data: AgentData,
  providerId: string,
  key: string,
  answers?: Record<string, string>,
): Promise<ModelProviderList> {
  return changeProviders(data, () => data.agents.connectProviderWithApiKey(providerId, key, answers));
}

export function completeProviderOAuthSignIn(data: AgentData, attemptId: string, code: string): Promise<ModelProviderList> {
  return changeProviders(data, () => data.agents.completeProviderOAuthSignIn(attemptId, code));
}

export function signInToOpenRouter(data: AgentData): Promise<ModelProviderList> {
  return changeProviders(data, () => data.agents.signInToOpenRouter());
}

// Polling is a change, not a read: once a sign-in is over, the main process forgets its attempt, and polling it again
// fails. A sign-in found complete connects the provider and changes the models.
export async function pollProviderOAuthSignIn({ queryClient, agents }: AgentData, attemptId: string): Promise<ProviderOAuthStatus> {
  const status = await runChange(
    () => agents.pollProviderOAuthSignIn(attemptId),
    () => markStale(queryClient, PROVIDER_KEYS),
  );
  if (status.status === 'complete') await markStale(queryClient, PROVIDER_KEYS);
  return status;
}

export function connectClaudeSubscription(data: AgentData): Promise<ClaudeSubscriptionSetup> {
  return changeClaudeSubscription(data, () => data.agents.connectClaudeSubscription());
}

export function disconnectClaudeSubscription(data: AgentData): Promise<ClaudeSubscriptionSetup> {
  return changeClaudeSubscription(data, () => data.agents.disconnectClaudeSubscription());
}

// Downloaded or cancelled, the download is over: the status no longer lists it among the downloads. A downloaded model
// is also one more model.
export async function pullOllamaModel({ queryClient, agents }: AgentData, name: string): Promise<PullResult> {
  const result = await runChange(
    () => agents.pullOllamaModel(name),
    () => markStale(queryClient, OLLAMA_KEYS),
  );
  await markStale(queryClient, result === 'downloaded' ? OLLAMA_KEYS : [OLLAMA_STATUS_KEY]);
  return result;
}

// False when the user does not confirm the deletion.
export async function deleteOllamaModel({ queryClient, agents }: AgentData, name: string): Promise<boolean> {
  const isDeleted = await runChange(
    () => agents.deleteOllamaModel(name),
    () => markStale(queryClient, OLLAMA_KEYS),
  );
  if (isDeleted) await markStale(queryClient, OLLAMA_KEYS);
  return isDeleted;
}

// A problem with the draft when the main process refused it.
export async function addMcpServer({ queryClient, agents }: AgentData, draft: McpServerDraft): Promise<McpServerDraftProblem | null> {
  const problem = await runChange(
    () => agents.addMcpServer(draft),
    () => markStale(queryClient, CONNECTOR_KEYS),
  );
  if (!problem) await markStale(queryClient, CONNECTOR_KEYS);
  return problem;
}

export async function updateMcpServer(
  { queryClient, agents }: AgentData,
  currentName: string,
  draft: McpServerDraft,
): Promise<McpServerDraftProblem | null> {
  const problem = await runChange(
    () => agents.updateMcpServer(currentName, draft),
    () => markStale(queryClient, CONNECTOR_KEYS),
  );
  if (!problem) await markStale(queryClient, CONNECTOR_KEYS);
  return problem;
}

// False when the user does not confirm the deletion.
export async function deleteMcpServer({ queryClient, agents }: AgentData, name: string): Promise<boolean> {
  const isDeleted = await runChange(
    () => agents.deleteMcpServer(name),
    () => markStale(queryClient, CONNECTOR_KEYS),
  );
  if (isDeleted) await markStale(queryClient, CONNECTOR_KEYS);
  return isDeleted;
}

export async function addRecommendedConnector(
  { queryClient, agents }: AgentData,
  connectorId: string,
): Promise<RecommendedConnectorSummary[]> {
  const answer = await runChange(
    () => agents.addRecommendedConnector(connectorId),
    () => markStale(queryClient, CONNECTOR_KEYS),
  );
  const connectors = write(queryClient, recommendedConnectorsQuery(agents).queryKey, answer);
  await markStale(queryClient, [MCP_SERVERS_KEY, PROJECT_CONNECTORS_KEY]);
  return connectors;
}

// False when the user does not confirm the deletion.
export async function deleteSession({ queryClient, agents }: AgentData, sessionId: string, title: Text): Promise<boolean> {
  const isDeleted = await runChange(
    () => agents.deleteSession(sessionId, title),
    () => markStale(queryClient, [SESSIONS_KEY]),
  );
  if (isDeleted) await markStale(queryClient, [SESSIONS_KEY]);
  return isDeleted;
}

// A provider signed in or out changes the models the main process lists. Logging out answers the same list when the
// user does not confirm: the window cannot tell, so it always marks the models stale.
async function changeProviders({ queryClient, agents }: AgentData, call: () => Promise<ModelProviderList>): Promise<ModelProviderList> {
  const providers = write(
    queryClient,
    modelProvidersQuery(agents).queryKey,
    await runChange(call, () => markStale(queryClient, PROVIDER_KEYS)),
  );
  await markStale(queryClient, [MODELS_KEY]);
  return providers;
}

// Connecting or disconnecting the Claude plan changes the providers and the models the main process lists. Disconnecting
// answers the same plan when the user does not confirm: the window cannot tell, so it always marks them stale.
async function changeClaudeSubscription(
  { queryClient, agents }: AgentData,
  call: () => Promise<ClaudeSubscriptionSetup>,
): Promise<ClaudeSubscriptionSetup> {
  const answer = await runChange(call, () => markStale(queryClient, CLAUDE_SUBSCRIPTION_KEYS));
  const setup = write(queryClient, claudeSubscriptionQuery(agents).queryKey, answer);
  await markStale(queryClient, [PROVIDERS_KEY, MODELS_KEY]);
  return setup;
}

async function runChange<Result>(call: () => Promise<Result>, markOnFailure: () => Promise<unknown>): Promise<Result> {
  try {
    return await call();
  } catch (error) {
    await markOnFailure();
    throw error;
  }
}

function findSettingsDependents(previous: Settings, next: Settings): QueryKey[] {
  return SETTINGS_DEPENDENTS.filter(({ fields }) => fields.some((field) => !isSame(previous[field], next[field]))).flatMap(
    ({ keys }) => keys,
  );
}

// The connectors of a project come from its worktree, its repository and the connectors it turned off; its reviews
// from the skills of its worktree (and the core skills, part 4 of #166). The history names each session after the
// project whose worktree holds it, by the title of its issue.
function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  const projectKeys = next.flatMap((project) => {
    const before = previous.find((candidate) => candidate.id === project.id);
    if (!before) return [];
    const hasMoved = before.worktreePath !== project.worktreePath;
    const hasConnectorsChanged =
      hasMoved || before.repositoryId !== project.repositoryId || !isSame(before.disabledConnectors, project.disabledConnectors);
    return [...(hasConnectorsChanged ? [buildProjectConnectorsKey(project.id)] : []), ...(hasMoved ? [buildReviewsKey(project.id)] : [])];
  });
  return isSame(listSessionNames(previous), listSessionNames(next)) ? projectKeys : [...projectKeys, SESSIONS_KEY];
}

function listSessionNames(projects: Project[]): string[][] {
  return projects
    .map(({ worktreePath, issue }) => [worktreePath, issue.title])
    .sort((left, right) => left.join().localeCompare(right.join()));
}

// Calls findStaleKeys each time new data is written to the key, with what it held before, from the moment it holds
// data. A key removed, or collected while unused, is then compared with what it last held. It marks without waiting:
// a change of another context resolves before a screen reads the agents data again.
function watchData<Data>(
  queryClient: QueryClient,
  queryKey: DataTag<QueryKey, Data, unknown>,
  findStaleKeys: (previous: Data, next: Data) => readonly QueryKey[],
): () => void {
  const queryHash = hashKey(queryKey);
  let last = queryClient.getQueryData(queryKey);
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success' || event.query.queryHash !== queryHash) return;
    const previous = last;
    last = event.action.data as Data;
    if (previous !== undefined) void markStale(queryClient, findStaleKeys(previous, last));
  });
}

function isSame(left: unknown, right: unknown): boolean {
  return hashKey([left]) === hashKey([right]);
}

function write<Data>(queryClient: QueryClient, queryKey: DataTag<QueryKey, Data, unknown>, data: Data): Data {
  queryClient.setQueryData(queryKey, data);
  return data;
}

async function markStale(queryClient: QueryClient, keys: readonly QueryKey[]): Promise<void> {
  await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
