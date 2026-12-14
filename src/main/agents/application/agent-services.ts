import fs from 'node:fs';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { McpServerSummary, ModelInfo, OllamaStatus, PullProgress, PullResult, SessionSummary } from '#shared/contract';
import { UserFacingError, text } from '#shared/errors.ts';
import { buildMcpServerSummaries } from '../domain/connectors.ts';
import { assertLocalModelName } from '../domain/local-models.ts';
import { type AgentConfigDependencies, buildRunningLocalProviderConfig } from './agent-config.ts';

const SESSION_POLL_INTERVAL_MS = 3000;
const MAX_SESSION_POLLS = 60;
const RECENT_SESSION_COUNT = 20;
const HISTORY_SESSION_COUNT = 300;

interface ServiceDependencies extends AgentConfigDependencies {
  confirmation: Confirmation;
  projects: ProjectRepository;
}

let cachedModels: ModelInfo[] | null = null;

export async function fetchModelCatalog(dependencies: AgentConfigDependencies, { refresh }: { refresh: boolean }): Promise<ModelInfo[]> {
  if (cachedModels && !refresh) return cachedModels;
  cachedModels = await dependencies.opencode.listModels(JSON.stringify(await buildRunningLocalProviderConfig(dependencies)));
  return cachedModels;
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
  if (localModels.listPullingModels().includes(name)) throw new UserFacingError('{name} is already downloading.', { name });
  const result = await localModels.pull(name, onProgress);
  if (result === 'downloaded') cachedModels = null;
  return result;
}

export async function deleteLocalModel(dependencies: ServiceDependencies, name: string): Promise<boolean> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Delete the local model {name}?', { name }),
    details: [text('Projects that use it fall back to the OpenCode default model.')],
    confirmLabel: text('Delete model'),
  });
  if (!isConfirmed) return false;
  await dependencies.localModels.deleteModel(name);
  cachedModels = null;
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
    title: session.title,
    directory: session.directory,
    updatedAt: new Date(session.updated).toISOString(),
    projectTitle: allProjects.find((project) => session.directory.endsWith(project.worktreePath))?.issue.title ?? null,
  }));
}

export async function deleteSession(dependencies: ServiceDependencies, sessionId: string, title: string): Promise<boolean> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Delete the session "{title}"?', { title }),
    details: [text('Its conversation is deleted from OpenCode. A project that used it starts a new session next time.')],
    confirmLabel: text('Delete session'),
  });
  if (!isConfirmed) return false;
  await dependencies.opencode.deleteSession(sessionId, dependencies.settings.fetch().repoPath);
  for (const project of dependencies.projects.fetchAll().filter((candidate) => candidate.agentSessionId === sessionId)) {
    dependencies.projects.update(project.id, { agentSessionId: null });
  }
  return true;
}
