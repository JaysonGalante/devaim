import type { OpencodeConfigTarget } from '#main/migration/application/import-settings.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { RecommendedConnectorSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { mergeMissingMcpServers } from '../domain/global-opencode-config.ts';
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
  dependencies.opencodeConfig.writeConfig(mergeMissingMcpServers(config, { [connector.id]: connector.config }).merged);
  return listRecommendedConnectors(dependencies);
}
