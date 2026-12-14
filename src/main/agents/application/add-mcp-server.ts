import type { OpencodeConfigTarget } from '#main/migration/application/import-settings.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { McpServerDraft, McpServerDraftProblem } from '#shared/contract';
import { UserFacingError, text } from '#shared/errors.ts';
import { mergeMissingMcpServers } from '../domain/global-opencode-config.ts';
import { McpServerDraftError, buildMcpServer } from '../domain/mcp-server-draft.ts';
import type { McpConfig } from '../domain/opencode-config.ts';

interface ManualEntry {
  path: string;
  entry: string;
}

export function addMcpServer(
  { opencodeConfig, system }: { opencodeConfig: OpencodeConfigTarget; system: Pick<SystemGateway, 'homedir'> },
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
  const manualEntry = { path: configPath, entry: buildConfigEntry(server) };
  const currentConfig = readEditableConfig(opencodeConfig, manualEntry);
  const { merged, addedCount } = mergeMissingMcpServers(currentConfig, { [server.name]: server.config });
  if (addedCount === 0)
    return { field: 'name', message: text('The OpenCode config already has a server named {name}.', { name: server.name }) };
  try {
    opencodeConfig.writeConfig(merged);
  } catch (error) {
    throw buildManualEntryError(error as Error, manualEntry);
  }
  return null;
}

function buildConfigEntry({ name, config }: { name: string; config: McpConfig }): string {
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
    throw new UserFacingError('{path} has comments, so devaim did not change it. Add this entry under "mcp" by hand: {entry}', {
      ...manualEntry,
    });
  return config;
}

function buildManualEntryError(error: Error, manualEntry: ManualEntry): UserFacingError {
  return new UserFacingError('devaim could not edit {path} ({error}). Add this entry under "mcp" by hand: {entry}', {
    ...manualEntry,
    error: error.message,
  });
}
