import fs from 'node:fs';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { McpServerSummary, ModelInfo, ModelList, OllamaStatus, PullProgress, PullResult, SessionSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { type TurnedOffSwitch, canBeFreeModel, findTurnedOffSwitch } from '#shared/turned-off-models.ts';
import { findProviderLabel } from '../domain/model-providers.ts';
import { buildMcpServerSummaries } from '../domain/connectors.ts';
import { assertLocalModelName } from '../domain/local-models.ts';
import { type AgentConfigDependencies, buildModelListConfigContent } from './agent-config.ts';
import type { OpencodeGateway } from './ports.ts';

const SESSION_POLL_INTERVAL_MS = 3000;
const MAX_SESSION_POLLS = 60;
const RECENT_SESSION_COUNT = 20;
const HISTORY_SESSION_COUNT = 300;

interface ServiceDependencies extends AgentConfigDependencies {
  confirmation: Confirmation;
  projects: ProjectRepository;
}

interface ModelCatalog {
  key: string;
  models: Promise<ModelInfo[]>;
}

type ModelCatalogDependencies = Parameters<typeof buildModelListConfigContent>[0] & { opencode: Pick<OpencodeGateway, 'listModels'> };

let cachedCatalog: ModelCatalog | null = null;

export async function listModels(dependencies: ModelCatalogDependencies, { refresh }: { refresh: boolean }): Promise<ModelList> {
  const models = await fetchModelCatalog(dependencies, { refresh }).catch((error: Error) => {
    console.warn(`OpenCode did not list its models: ${error.message}`);
    return null;
  });
  const { disabledProviderIds, areFreeModelsEnabled } = dependencies.settings.fetch();
  return {
    models: (models ?? []).filter(({ providerId }) => !disabledProviderIds.includes(providerId)),
    areModelsListed: models !== null,
    disabledProviderIds,
    providerLabels: Object.fromEntries(disabledProviderIds.map((providerId) => [providerId, findProviderLabel(providerId)])),
    areFreeModelsEnabled,
  };
}

export async function findTurnedOffSwitchNow(dependencies: ModelCatalogDependencies, modelId: string): Promise<TurnedOffSwitch | null> {
  const { disabledProviderIds, areFreeModelsEnabled } = dependencies.settings.fetch();
  const modelList =
    !areFreeModelsEnabled && canBeFreeModel(modelId)
      ? await listModels(dependencies, { refresh: false })
      : { models: [], areModelsListed: false, disabledProviderIds, areFreeModelsEnabled };
  return findTurnedOffSwitch(modelId, modelList);
}

export async function fetchModelCatalog(dependencies: ModelCatalogDependencies, { refresh }: { refresh: boolean }): Promise<ModelInfo[]> {
  const configContent = await buildModelListConfigContent(dependencies);
  const key = JSON.stringify({ configContent, areFreeModelsEnabled: dependencies.settings.fetch().areFreeModelsEnabled });
  if (cachedCatalog?.key === key && !refresh) return cachedCatalog.models;
  const previousCatalog = cachedCatalog;
  const catalog = { key, models: dependencies.opencode.listModels(configContent) };
  cachedCatalog = catalog;
  catalog.models.catch(() => {
    if (cachedCatalog === catalog) cachedCatalog = previousCatalog;
  });
  return catalog.models;
}

export async function waitForAgentSessionId(
  { opencode }: AgentConfigDependencies,
  worktreePath: string,
  launchedAt: number,
): Promise<string | null> {
  const directories = new Set([worktreePath, fs.realpathSync(worktreePath)]);
  for (let poll = 0; poll < MAX_SESSION_POLLS; poll += 1) {
    await new Promise((resolve) => setTimeout(resolve, SESSION_POLL_INTERVAL_MS));
    const sessions = await opencode.listSessions(worktreePath, RECENT_SESSION_COUNT);
    const session = sessions.find((candidate) => directories.has(candidate.directory) && candidate.created >= launchedAt);
    if (session) return session.id;
  }
  return null;
}

export async function fetchLocalModelStatus({ localModels }: AgentConfigDependencies): Promise<OllamaStatus> {
  const isRunning = await localModels.isRunning();
  return {
    isInstalled: localModels.isInstalled(),
    isRunning,
    models: isRunning ? await localModels.listModels() : [],
    pullingModels: localModels.listPullingModels(),
  };
}

export async function pullLocalModel(
  { localModels }: AgentConfigDependencies,
  name: string,
  onProgress: (progress: PullProgress) => void,
): Promise<PullResult> {
  assertLocalModelName(name);
  if (localModels.listPullingModels().includes(name)) throw new UserFacingError('errors.localModels.alreadyDownloading', { name });
  return localModels.pull(name, onProgress);
}

export async function deleteLocalModel(dependencies: ServiceDependencies, name: string): Promise<boolean> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('settings.localModels.deleteConfirm', { name }),
    details: [text('settings.localModels.deleteDetails')],
    confirmLabel: text('settings.localModels.deleteModel'),
  });
  if (!isConfirmed) return false;
  await dependencies.localModels.deleteModel(name);
  return true;
}

export async function listMcpServers({ settings, opencode, claude }: AgentConfigDependencies): Promise<McpServerSummary[]> {
  const { repoPath } = settings.fetch();
  return buildMcpServerSummaries(await opencode.fetchMcpServers(repoPath), claude.readMcpServers({ repoPath, worktreePath: repoPath }));
}

export async function listSessionHistory({ settings, opencode, projects }: ServiceDependencies): Promise<SessionSummary[]> {
  const sessions = await opencode.listSessions(settings.fetch().repoPath, HISTORY_SESSION_COUNT);
  const allProjects = projects.fetchAll();
  return sessions.map((session) => ({
    id: session.id,
    title: session.title ?? '',
    directory: session.directory,
    updatedAt: new Date(session.updated).toISOString(),
    projectTitle: allProjects.find((project) => session.directory.endsWith(project.worktreePath))?.issue.title ?? null,
  }));
}

export async function deleteSession(dependencies: ServiceDependencies, sessionId: string, title: Text): Promise<boolean> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('settings.history.deleteConfirm', { title }),
    details: [text('settings.history.deleteDetails')],
    confirmLabel: text('settings.history.deleteSession'),
  });
  if (!isConfirmed) return false;
  await dependencies.opencode.deleteSession(sessionId, dependencies.settings.fetch().repoPath);
  for (const project of dependencies.projects.fetchAll().filter((candidate) => candidate.agentSessionId === sessionId)) {
    dependencies.projects.update(project.id, { agentSessionId: null });
  }
  return true;
}
