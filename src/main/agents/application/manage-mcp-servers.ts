import type { OpencodeConfigTarget } from '#main/migration/application/import-settings.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { McpServerDraft, McpServerDraftProblem, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { removeDisabledConnector, renameDisabledConnector } from '../domain/connectors.ts';
import { mergeMissingMcpServers, removeMcpServerFromConfig, updateMcpServerInConfig } from '../domain/global-opencode-config.ts';
import { McpServerDraftError, buildMcpServer } from '../domain/mcp-server-draft.ts';
import type { McpConfig } from '../domain/opencode-config.ts';

interface ManualEntry {
  path: string;
  entry: string;
}

interface AddMcpServerDependencies {
  opencodeConfig: OpencodeConfigTarget;
  system: Pick<SystemGateway, 'homedir'>;
}

interface UpdateMcpServerDependencies extends AddMcpServerDependencies {
  projects: Pick<ProjectRepository, 'fetchAll' | 'update'>;
  notify?: (event: 'projectUpdated', payload: Project) => void;
}

interface DeleteMcpServerDependencies {
  opencodeConfig: OpencodeConfigTarget;
  confirmation: Confirmation;
  projects: Pick<ProjectRepository, 'fetchAll' | 'update'>;
  notify?: (event: 'projectUpdated', payload: Project) => void;
}

export function addMcpServer({ opencodeConfig, system }: AddMcpServerDependencies, draft: McpServerDraft): McpServerDraftProblem | null {
  const configPath = opencodeConfig.findConfigPath();
  let server: ReturnType<typeof buildMcpServer>;
  try {
    server = buildMcpServer(draft, { homeDirectory: system.homedir, configPath });
  } catch (error) {
    if (error instanceof McpServerDraftError) return { field: error.field, message: error.text };
    throw error;
  }
  const manualEntry = { path: configPath, entry: buildConfigEntry(server) };
  const currentConfig = readEditableConfig(opencodeConfig, manualEntry);
  const { merged, addedCount } = mergeMissingMcpServers(currentConfig, { [server.name]: server.config });
  if (addedCount === 0) return { field: 'name', message: text('errors.connectors.nameTaken', { name: server.name }) };
  try {
    opencodeConfig.writeConfig(merged);
  } catch (error) {
    throw buildManualEntryError(error as Error, manualEntry);
  }
  return null;
}

export function updateMcpServer(
  { opencodeConfig, system, projects, notify }: UpdateMcpServerDependencies,
  currentName: string,
  draft: McpServerDraft,
): McpServerDraftProblem | null {
  const configPath = opencodeConfig.findConfigPath();
  let server: ReturnType<typeof buildMcpServer>;
  try {
    server = buildMcpServer(draft, { homeDirectory: system.homedir, configPath });
  } catch (error) {
    if (error instanceof McpServerDraftError) return { field: error.field, message: error.text };
    throw error;
  }
  const fallbackEntry = buildConfigEntry(server);
  let currentConfig: Record<string, unknown> | null;
  try {
    currentConfig = opencodeConfig.readConfig();
  } catch (error) {
    throw new UserFacingError('errors.connectors.configNotUpdated', {
      path: configPath,
      currentName,
      entry: fallbackEntry,
      error: (error as Error).message,
    });
  }
  if (!currentConfig) {
    throw new UserFacingError('errors.connectors.commentedConfigUpdate', {
      path: configPath,
      currentName,
      entry: fallbackEntry,
    });
  }
  const result = updateMcpServerInConfig(currentConfig, currentName, server);
  if (result.status === 'name-taken') return { field: 'name', message: text('errors.connectors.nameTaken', { name: server.name }) };
  if (result.status === 'not-found') throw new UserFacingError('errors.connectors.notFound', { name: currentName, path: configPath });
  try {
    opencodeConfig.writeConfig(result.updated);
  } catch (error) {
    throw new UserFacingError('errors.connectors.configNotUpdated', {
      path: configPath,
      currentName,
      entry: formatConfigEntry(server.name, result.entry),
      error: (error as Error).message,
    });
  }
  if (server.name !== currentName) {
    for (const project of projects.fetchAll()) {
      const disabledConnectors = renameDisabledConnector(project.disabledConnectors, currentName, server.name);
      if (!disabledConnectors) continue;
      const updatedProject = projects.update(project.id, { disabledConnectors });
      notify?.('projectUpdated', updatedProject);
    }
  }
  return null;
}

export async function deleteMcpServer(
  { opencodeConfig, confirmation, projects, notify }: DeleteMcpServerDependencies,
  name: string,
): Promise<boolean> {
  const isConfirmed = await confirmation.confirm({
    message: text('settings.connectors.deleteConfirm', { name }),
    details: [text('settings.connectors.deleteDetails')],
    confirmLabel: text('settings.connectors.deleteServer'),
  });
  if (!isConfirmed) return false;

  const configPath = opencodeConfig.findConfigPath();
  let currentConfig: Record<string, unknown> | null;
  try {
    currentConfig = opencodeConfig.readConfig();
  } catch (error) {
    throw new UserFacingError('errors.connectors.configNotDeleted', {
      path: configPath,
      name,
      error: (error as Error).message,
    });
  }
  if (!currentConfig) {
    throw new UserFacingError('errors.connectors.commentedConfigDelete', { path: configPath, name });
  }
  const result = removeMcpServerFromConfig(currentConfig, name);
  if (result.status === 'not-found') throw new UserFacingError('errors.connectors.notFound', { name, path: configPath });
  try {
    opencodeConfig.writeConfig(result.updated);
  } catch (error) {
    throw new UserFacingError('errors.connectors.configNotDeleted', {
      path: configPath,
      name,
      error: (error as Error).message,
    });
  }
  for (const project of projects.fetchAll()) {
    const disabledConnectors = removeDisabledConnector(project.disabledConnectors, name);
    if (!disabledConnectors) continue;
    const updatedProject = projects.update(project.id, { disabledConnectors });
    notify?.('projectUpdated', updatedProject);
  }
  return true;
}

function buildConfigEntry({ name, config }: { name: string; config: McpConfig }): string {
  return formatConfigEntry(name, config);
}

function formatConfigEntry(name: string, config: unknown): string {
  return `${JSON.stringify(name)}: ${JSON.stringify(config)}`;
}

function readEditableConfig(opencodeConfig: OpencodeConfigTarget, manualEntry: ManualEntry): Record<string, unknown> {
  let config: Record<string, unknown> | null;
  try {
    config = opencodeConfig.readConfig();
  } catch (error) {
    throw buildManualEntryError(error as Error, manualEntry);
  }
  if (!config)
    throw new UserFacingError('errors.connectors.commentedConfig', {
      ...manualEntry,
    });
  return config;
}

function buildManualEntryError(error: Error, manualEntry: ManualEntry): UserFacingError {
  return new UserFacingError('errors.connectors.configNotEdited', {
    ...manualEntry,
    error: error.message,
  });
}
