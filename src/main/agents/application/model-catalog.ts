import { isDeepStrictEqual } from 'node:util';
import type { ModelInfo, ModelList } from '#shared/contract';
import { type TurnedOffSwitch, canBeFreeModel, findTurnedOffSwitch } from '#shared/turned-off-models.ts';
import { CLAUDE_AGENT_PROVIDER_ID } from '../domain/claude-subscription.ts';
import { filterProviderVariants } from '../domain/model-catalog.ts';
import { findProviderLabel } from '../domain/model-providers.ts';
import { type AgentConfigDependencies, buildModelListConfigContent } from './agent-config.ts';
import type { ClaudeCodeGateway, OpencodeGateway } from './ports.ts';

interface ModelCatalog {
  opencode: Pick<OpencodeGateway, 'listModels'>;
  key: string;
  models: Promise<ModelInfo[]>;
}

type ModelCatalogDependencies = Parameters<typeof buildModelListConfigContent>[0] & {
  opencode: Pick<OpencodeGateway, 'listModels'>;
  claude?: Pick<ClaudeCodeGateway, 'fetchSupportedEfforts'> & Partial<AgentConfigDependencies['claude']>;
};

let cachedCatalog: ModelCatalog | null = null;

export async function listModels(dependencies: ModelCatalogDependencies, { refresh }: { refresh: boolean }): Promise<ModelList> {
  const switches = readModelSwitches(dependencies);
  const models = await fetchModelCatalog(dependencies, { refresh }).catch((error: Error) => {
    console.warn(`OpenCode did not list its models: ${error.message}`);
    return null;
  });
  // The user changed a switch meanwhile: the models of a provider turned back on are missing from this list.
  if (!isDeepStrictEqual(readModelSwitches(dependencies), switches)) return listModels(dependencies, { refresh: false });
  const { disabledProviderIds, areFreeModelsEnabled } = switches;
  return {
    models: (models ?? []).filter(({ providerId }) => !disabledProviderIds.includes(providerId)),
    areModelsListed: models !== null,
    disabledProviderIds,
    providerLabels: Object.fromEntries(disabledProviderIds.map((providerId) => [providerId, findProviderLabel(providerId)])),
    areFreeModelsEnabled,
  };
}

export async function findTurnedOffSwitchNow(dependencies: ModelCatalogDependencies, modelId: string): Promise<TurnedOffSwitch | null> {
  const switches = readModelSwitches(dependencies);
  const modelList =
    !switches.areFreeModelsEnabled && canBeFreeModel(modelId)
      ? await listModels(dependencies, { refresh: false })
      : { models: [], areModelsListed: false, ...switches };
  return findTurnedOffSwitch(modelId, modelList);
}

function readModelSwitches({ settings }: Pick<ModelCatalogDependencies, 'settings'>) {
  const { disabledProviderIds, areFreeModelsEnabled } = settings.fetch();
  return { disabledProviderIds, areFreeModelsEnabled };
}

export function invalidateModelCatalog(): void {
  cachedCatalog = null;
}

export async function fetchModelCatalogForCheck(
  dependencies: ModelCatalogDependencies,
  isSatisfied: (models: ModelInfo[]) => boolean,
): Promise<ModelInfo[] | null> {
  const wasCached = cachedCatalog?.opencode === dependencies.opencode;
  const first = await fetchModelCatalog(dependencies, { refresh: false }).catch(() => null);
  if (!first) return null;
  if (isSatisfied(first) || !wasCached) return first;
  return fetchModelCatalog(dependencies, { refresh: true }).catch(() => null);
}

export async function fetchModelCatalog(dependencies: ModelCatalogDependencies, { refresh }: { refresh: boolean }): Promise<ModelInfo[]> {
  const configContent = await buildModelListConfigContent(dependencies);
  const key = JSON.stringify({ configContent, areFreeModelsEnabled: dependencies.settings.fetch().areFreeModelsEnabled });
  if (cachedCatalog?.opencode === dependencies.opencode && cachedCatalog.key === key && !refresh) return cachedCatalog.models;
  const previousCatalog = cachedCatalog;
  const catalog = { opencode: dependencies.opencode, key, models: loadModelCatalog(dependencies, configContent, { refresh }) };
  cachedCatalog = catalog;
  catalog.models.catch(() => {
    if (cachedCatalog === catalog) cachedCatalog = previousCatalog;
  });
  return catalog.models;
}

async function loadModelCatalog(
  dependencies: ModelCatalogDependencies,
  configContent: string,
  { refresh }: { refresh: boolean },
): Promise<ModelInfo[]> {
  const models = await dependencies.opencode.listModels(configContent, { refresh });
  if (!dependencies.claude?.fetchSupportedEfforts || !models.some((model) => model.providerId === CLAUDE_AGENT_PROVIDER_ID)) {
    return models;
  }
  const supportedEfforts = await dependencies.claude.fetchSupportedEfforts().catch(() => null);
  return filterProviderVariants(models, CLAUDE_AGENT_PROVIDER_ID, supportedEfforts);
}
