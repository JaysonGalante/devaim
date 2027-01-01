import { type DataTag, type QueryClient, type QueryKey, hashKey, queryOptions } from '@tanstack/vue-query';
import { type ProjectGateway, projectsQuery } from '#renderer/projects/index.ts';
import { type SettingsGateway, accountsQuery, markSettingsStale, settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import { isSame, markForNextShow, markStale, runChange, watchData, write } from '#renderer/shared/cache/index.ts';
import type { TerminalGateway } from '#renderer/terminals/index.ts';
import type {
  ClaudeSubscriptionSetup,
  McpServerDraft,
  McpServerDraftProblem,
  ModelProviderList,
  Project,
  ProviderOAuthStatus,
  PullResult,
  RecommendedConnectorSummary,
  Settings,
  TerminalStartRequest,
  TerminalStartResult,
} from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';
import type { AgentGateway } from './ports.ts';

export interface AgentData {
  queryClient: QueryClient;
  agents: AgentGateway;
}

// What starting a terminal needs: the terminal of a review changes agents data.
export interface AgentTerminalData {
  queryClient: QueryClient;
  terminals: TerminalGateway;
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
const REVIEWS_KEY = ['agents', 'reviews'] as const;
// Adding, changing or removing an MCP server changes the servers, which recommended connectors are added, and the
// connectors of every project.
const CONNECTOR_KEYS = [MCP_SERVERS_KEY, RECOMMENDED_CONNECTORS_KEY, PROJECT_CONNECTORS_KEY];
const OLLAMA_KEYS = [OLLAMA_STATUS_KEY, MODELS_KEY];
// What Settings → Connectors and Settings → History read from the repository, again each time they show.
const REPOSITORY_KEYS = [MCP_SERVERS_KEY, RECOMMENDED_CONNECTORS_KEY, SESSIONS_KEY];
// The other agents data the main process reads from each field of the settings.
const SETTINGS_DEPENDENTS: ReadonlyArray<{ fields: ReadonlyArray<keyof Settings>; keys: readonly QueryKey[] }> = [
  { fields: ['areFreeModelsEnabled', 'disabledProviderIds'], keys: [MODELS_KEY] },
  { fields: ['vertexProjectId'], keys: [PROVIDERS_KEY, VERTEX_STATUS_KEY, MODELS_KEY] },
  { fields: ['vertexLocation'], keys: [VERTEX_STATUS_KEY, MODELS_KEY] },
  { fields: ['repoPath', 'repositories', 'defaultRepositoryId'], keys: [PROJECT_CONNECTORS_KEY] },
];

function buildProjectConnectorsKey(projectId: string) {
  return [...PROJECT_CONNECTORS_KEY, projectId] as const;
}

function buildReviewsKey(projectId: string) {
  return [...REVIEWS_KEY, projectId] as const;
}

// Each is read again each time it is asked for: the main process reads it from OpenCode, Claude Code, Ollama or the
// Google Cloud CLI, which change outside devaim.

// The models of the providers turned on. The main process keeps what OpenCode listed until a sign-in, a key, the
// providers turned off, the free models or the local models change: refreshModels() has OpenCode list them again.
export function modelsQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: MODELS_KEY, queryFn: () => agents.listModels(false) });
}

export function quickPromptModelsQuery(agents: AgentGateway) {
  return queryOptions({ queryKey: [...MODELS_KEY, 'quick-prompts'], queryFn: () => agents.listQuickPromptModels() });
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

// Lists the models as the window opens, so that the first screen that needs them does not wait. A screen that reads them
// meanwhile shares this read. A failure says nothing: the screen reads them again.
export function prepareModels({ queryClient, agents }: AgentData): void {
  queryClient.query(modelsQuery(agents)).catch(() => undefined);
}

// Has OpenCode list the models again, for what changes them outside devaim, such as the sign-in of the Google Cloud CLI.
// A model can come meanwhile, such as one that Ollama downloaded. So the screens read the list that the main process has
// at the end, and not this answer, which can be older.
export async function refreshModels({ queryClient, agents }: AgentData): Promise<void> {
  await agents.listModels(true);
  await markStale(queryClient, [MODELS_KEY]);
}

// The history lists the OpenCode sessions, which a change of another context can create, such as starting an agent.
// The History reads them each time it is shown, on Refresh and after a deletion. This marks them stale without reading
// them, so the change waits for no read of the sessions, even while the History stays mounted, hidden.
export async function markSessionHistoryStale(queryClient: QueryClient): Promise<void> {
  await markForNextShow(queryClient, [SESSIONS_KEY]);
}

// The History reads the sessions again each time it is shown, and shows the answer or the error: nothing tells devaim
// when OpenCode changes one, such as the title it gives after the first message or a session made outside devaim.
export async function readSessionHistoryAgain(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [SESSIONS_KEY]);
}

// Settings → Local models reads the status of Ollama again each time it is shown, and shows the answer: Ollama starts,
// stops and gets models outside devaim. Only that screen and its downloads and deletions change it.
export async function readOllamaStatusAgain(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [OLLAMA_STATUS_KEY]);
}

// Settings → Model providers reads Vertex AI, the Claude plan and the providers again each time it is shown, and shows
// the answers: the Google sign-in, Claude Code and the sign-ins of OpenCode change outside devaim.
export async function readModelProvidersAgain(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [VERTEX_STATUS_KEY, CLAUDE_SUBSCRIPTION_KEY, PROVIDERS_KEY]);
}

// The models the main process keeps, which a change of another context can list again, such as starting an agent whose
// model is missing from them. A screen showing them reads them again at once, but the change does not wait for it:
// OpenCode can take seconds to list them, and neither an agent nor a run depends on what that screen shows.
export function markModelsStale(queryClient: QueryClient): void {
  void markStale(queryClient, [MODELS_KEY]);
}

// The MCP servers, the recommended connectors added, and the connectors of every project, which a change of another
// context can change, such as importing the MCP servers of Claude Code. Settings → Connectors reads the servers and the
// recommended connectors again each time it shows: marking them reads nothing, so the change waits for no read of the
// section, mounted while hidden. A screen showing the connectors of a project reads them again.
export async function markConnectorsStale(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    markForNextShow(queryClient, [MCP_SERVERS_KEY, RECOMMENDED_CONNECTORS_KEY]),
    markStale(queryClient, [PROJECT_CONNECTORS_KEY]),
  ]);
}

// Settings → Connectors reads the MCP servers and the recommended connectors again each time it is shown, and once a
// sign-in to a server ends: the configs of OpenCode and of Claude Code change outside devaim.
export async function readConnectorsAgain(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [MCP_SERVERS_KEY, RECOMMENDED_CONNECTORS_KEY]);
}

// The reviews of every project, which come from the core skills: a change of the skills context can change them.
export async function markReviewsStale(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [REVIEWS_KEY]);
}

// Marks stale the agents data that a change of the settings, of the accounts or of a project changes, whether a change
// of the window, an event of the main process or a read brought it, until the returned function is called. What Settings
// reads again on each show is marked for that show: the connectors and the history, which come from the repository. The
// history also names each session after the project whose worktree holds it, by the title of its issue.
export function connectAgents({ queryClient, settings, projects }: AgentSources): () => void {
  const stops = [
    watchData(queryClient, settingsQuery(settings).queryKey, findSettingsDependents),
    watchData(
      queryClient,
      settingsQuery(settings).queryKey,
      (previous, next) => (previous.repoPath === next.repoPath ? [] : REPOSITORY_KEYS),
      markForNextShow,
    ),
    watchData(queryClient, accountsQuery(settings).queryKey, (previous, next) => [
      ...(isSame(previous.claudeCode, next.claudeCode) ? [] : [CLAUDE_SUBSCRIPTION_KEY]),
      ...(previous.googleCloud.isInstalled === next.googleCloud.isInstalled ? [] : [VERTEX_STATUS_KEY]),
    ]),
    watchData(queryClient, projectsQuery(projects).queryKey, findProjectsDependents),
    watchData(
      queryClient,
      projectsQuery(projects).queryKey,
      (previous, next) => (isSame(listSessionNames(previous), listSessionNames(next)) ? [] : [SESSIONS_KEY]),
      markForNextShow,
    ),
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
    () => markProvidersStale(queryClient),
  );
  if (status.status === 'complete') await markProvidersStale(queryClient);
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
  const connectors = await writeOverReads(queryClient, recommendedConnectorsQuery(agents).queryKey, answer);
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
  const answer = await runChange(call, () => markProvidersStale(queryClient));
  const providers = await writeOverReads(queryClient, modelProvidersQuery(agents).queryKey, answer);
  markModelsStale(queryClient);
  return providers;
}

// Connecting or disconnecting the Claude plan changes the providers and the models the main process lists. Disconnecting
// answers the same plan when the user does not confirm: the window cannot tell, so it always marks them stale.
async function changeClaudeSubscription(
  { queryClient, agents }: AgentData,
  call: () => Promise<ClaudeSubscriptionSetup>,
): Promise<ClaudeSubscriptionSetup> {
  const answer = await runChange(call, () =>
    Promise.all([markStale(queryClient, [CLAUDE_SUBSCRIPTION_KEY]), markProvidersStale(queryClient)]),
  );
  const setup = await writeOverReads(queryClient, claudeSubscriptionQuery(agents).queryKey, answer);
  await markProvidersStale(queryClient);
  return setup;
}

// What a sign-in, a key or a disconnection changes. It resolves once a screen showing the providers has read them again,
// but does not wait for the models: the button or the dialog of the change would wait for OpenCode to list them.
function markProvidersStale(queryClient: QueryClient): Promise<void> {
  markModelsStale(queryClient);
  return markStale(queryClient, [PROVIDERS_KEY]);
}

// Writes the answer of a change, once the read of the same data that runs, if any, is cancelled: that read started
// before the answer, and would write older data over it, such as a provider still signed in, or the Claude plan still
// connecting, which Settings → Model providers would connect again. The answer wins. The cancel reverts the read at
// once; awaiting it lets the cancelled read settle before the write.
async function writeOverReads<Data>(queryClient: QueryClient, queryKey: DataTag<QueryKey, Data, unknown>, answer: Data): Promise<Data> {
  await queryClient.cancelQueries({ queryKey, exact: true });
  return write(queryClient, queryKey, answer);
}

// A key that several changed fields depend on comes once, such as the status of Vertex AI for its project and its
// region: a screen showing it reads it once. Keys are compared by their hash, as the cache does.
function findSettingsDependents(previous: Settings, next: Settings): QueryKey[] {
  const keys = SETTINGS_DEPENDENTS.filter(({ fields }) => fields.some((field) => !isSame(previous[field], next[field]))).flatMap(
    ({ keys: dependents }) => dependents,
  );
  return [...new Map(keys.map((key) => [hashKey(key), key])).values()];
}

// The connectors of a project come from its worktree and its repository. The project itself says which ones are off, so
// OpenCode does not list them all again when the user turns one off (useProjectConnectors()). The reviews come from the
// skills of its worktree (the core skills mark them with markReviewsStale()).
function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  return next.flatMap((project) => {
    const before = previous.find((candidate) => candidate.id === project.id);
    if (!before) return [];
    const hasMoved = before.worktreePath !== project.worktreePath;
    const hasConnectorsChanged = hasMoved || before.repositoryId !== project.repositoryId;
    return [...(hasConnectorsChanged ? [buildProjectConnectorsKey(project.id)] : []), ...(hasMoved ? [buildReviewsKey(project.id)] : [])];
  });
}

// What the history takes from the projects to name the sessions.
function listSessionNames(projects: Project[]): string[][] {
  return projects
    .map(({ worktreePath, issue }) => [worktreePath, issue.title])
    .sort((left, right) => left.join().localeCompare(right.join()));
}

// Starts an agent of a project. Its first start creates an OpenCode session, and each start of a review creates one too, which the
// history lists. Before either, the main process lists the models again when the model of the project is missing from those it
// keeps. The window cannot tell whether it did either, so it always marks the history and the models stale, and also when the
// start fails, as the main process may fail after.
export async function trackAgentStart<Result>(queryClient: QueryClient, start: () => Promise<Result>): Promise<Result> {
  const markAgentData = () => {
    markModelsStale(queryClient);
    return markSessionHistoryStale(queryClient);
  };
  const result = await runChange(start, markAgentData);
  await markAgentData();
  return result;
}

// Starts a terminal of the window, of any kind. The one of a review runs an agent.
export function startTerminal({ queryClient, terminals }: AgentTerminalData, request: TerminalStartRequest): Promise<TerminalStartResult> {
  const start = () => terminals.startTerminal(request);
  return request.kind.startsWith('review:') ? trackAgentStart(queryClient, start) : start();
}
