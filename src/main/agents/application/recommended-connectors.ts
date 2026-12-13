import type { RecommendedConnectorSummary } from '../../../shared/contract/agents.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import type { OpencodeConfigTarget } from '../../migration/application/import-settings.ts';
import { mergeMissingEntries } from '../../migration/domain/claude-import.ts';
import type { SettingsStore } from '../../settings/application/ports.ts';
import { RECOMMENDED_CONNECTORS, findRecommendedConnector } from '../domain/recommended-connectors.ts';
import type { OpencodeGateway } from './ports.ts';

interface RecommendedConnectorDependencies {
  settings: SettingsStore;
  opencode: OpencodeGateway;
  opencodeConfig: OpencodeConfigTarget;
}

export async function listRecommendedConnectors({
  settings,
  opencode,
}: RecommendedConnectorDependencies): Promise<RecommendedConnectorSummary[]> {
  const installedServers = await opencode.fetchMcpServers(settings.fetch().repoPath);
  return RECOMMENDED_CONNECTORS.map(({ id, name, description }) => ({ id, name, description, isAdded: id in installedServers }));
}

export async function addRecommendedConnector(
  dependencies: RecommendedConnectorDependencies,
  connectorId: string,
): Promise<RecommendedConnectorSummary[]> {
  const connector = findRecommendedConnector(connectorId);
  const config = dependencies.opencodeConfig.readConfig();
  if (!config) throw new UserFacingError('The OpenCode config has comments, so devaim did not change it. Add these entries by hand.');
  const { merged } = mergeMissingEntries((config.mcp ?? {}) as Record<string, unknown>, { [connector.id]: connector.config });
  dependencies.opencodeConfig.writeConfig({ ...config, mcp: merged });
  return listRecommendedConnectors(dependencies);
}
