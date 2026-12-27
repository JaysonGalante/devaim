import fs from 'node:fs';
import path from 'node:path';
import type { OpenConversations } from '#main/conversations/application/open-conversations.ts';
import type { OpencodeConfigTarget } from '#main/migration/application/import-settings.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { McpServerSummary, OllamaStatus, PullProgress, PullResult, SessionSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { buildMcpServerSummaries } from '../domain/connectors.ts';
import { assertLocalModelName } from '../domain/local-models.ts';
import type { AgentConfigDependencies } from './agent-config.ts';
import { invalidateModelCatalog } from './model-catalog.ts';

const HISTORY_SESSION_COUNT = 300;

interface ServiceDependencies extends AgentConfigDependencies {
  confirmation: Confirmation;
  projects: ProjectRepository;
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
  dependencies: AgentConfigDependencies,
  name: string,
  onProgress: (progress: PullProgress) => void,
): Promise<PullResult> {
  const { localModels } = dependencies;
  assertLocalModelName(name);
  if (localModels.listPullingModels().includes(name)) throw new UserFacingError('errors.localModels.alreadyDownloading', { name });
  const result = await localModels.pull(name, onProgress);
  if (result === 'downloaded') invalidateModelCatalog(dependencies);
  return result;
}

export async function deleteLocalModel(dependencies: ServiceDependencies, name: string): Promise<boolean> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('settings.localModels.deleteConfirm', { name }),
    details: [text('settings.localModels.deleteDetails')],
    confirmLabel: text('settings.localModels.deleteModel'),
  });
  if (!isConfirmed) return false;
  await dependencies.localModels.deleteModel(name);
  invalidateModelCatalog(dependencies);
  return true;
}

export async function listMcpServers({
  settings,
  opencode,
  claude,
  opencodeConfig,
}: AgentConfigDependencies & { opencodeConfig: Pick<OpencodeConfigTarget, 'findConfigPath'> }): Promise<McpServerSummary[]> {
  const { repoPath } = settings.fetch();
  return buildMcpServerSummaries(
    await opencode.fetchMcpServerEntries(repoPath),
    claude.readMcpServers({ repoPath, worktreePath: repoPath }),
    {
      globalConfigPath: opencodeConfig.findConfigPath(),
      normalizePath: normalizeExistingPath,
    },
  );
}

function normalizeExistingPath(filePath: string): string {
  try {
    return fs.realpathSync.native(filePath);
  } catch {
    return path.resolve(filePath);
  }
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

export async function deleteSession(
  dependencies: ServiceDependencies & { openConversations: Pick<OpenConversations, 'close'> },
  sessionId: string,
  title: Text,
): Promise<boolean> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('settings.history.deleteConfirm', { title }),
    details: [text('settings.history.deleteDetails')],
    confirmLabel: text('settings.history.deleteSession'),
  });
  if (!isConfirmed) return false;
  const projects = dependencies.projects.fetchAll().filter((candidate) => candidate.agentSessionId === sessionId);
  await dependencies.openConversations.close(projects.map(({ id }) => id));
  await dependencies.opencode.deleteSession(sessionId);
  for (const { id } of projects) dependencies.projects.update(id, { agentSessionId: null });
  return true;
}
