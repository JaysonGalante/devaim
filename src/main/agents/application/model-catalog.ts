import { isDeepStrictEqual } from 'node:util';
import type { ModelInfo, ModelList } from '#shared/contract';
import { type TurnedOffSwitch, canBeFreeModel, findTurnedOffSwitch } from '#shared/turned-off-models.ts';
import { CLAUDE_AGENT_PROVIDER_ID } from '../domain/claude-subscription.ts';
import { buildModelCatalogKey, filterProviderVariants, findModelInfo } from '../domain/model-catalog.ts';
import { findProviderLabel } from '../domain/model-providers.ts';
import { type AgentConfigDependencies, buildModelListConfigContent } from './agent-config.ts';
import type { ClaudeCodeGateway, ModelCatalogStore, OpencodeGateway } from './ports.ts';

interface ModelCatalog {
  opencode: Pick<OpencodeGateway, 'listModels'>;
  key: string;
  models: Promise<ModelInfo[]>;
  hasFailed: boolean;
  // The last list known for the same config. While OpenCode lists the models, it is the one before, which the last run of
  // devaim may have saved.
  lastModels: ModelInfo[] | null;
}

type ModelCatalogDependencies = Parameters<typeof buildModelListConfigContent>[0] & {
  opencode: Pick<OpencodeGateway, 'listModels'>;
  claude?: Pick<ClaudeCodeGateway, 'fetchSupportedEfforts'> & Partial<AgentConfigDependencies['claude']>;
  savedModelCatalog: ModelCatalogStore;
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
  return describeModelList(models, switches);
}

export function describeModelList(
  models: ModelInfo[] | null,
  { disabledProviderIds, areFreeModelsEnabled }: Pick<ModelList, 'disabledProviderIds' | 'areFreeModelsEnabled'>,
): ModelList {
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
  const canBeHidden = !switches.areFreeModelsEnabled && canBeFreeModel(modelId) && !(await isInLastModels(dependencies, modelId));
  const modelList = canBeHidden ? await listModels(dependencies, { refresh: false }) : { models: [], areModelsListed: false, ...switches };
  return findTurnedOffSwitch(modelId, modelList);
}

async function isInLastModels(dependencies: ModelCatalogDependencies, modelId: string): Promise<boolean> {
  const catalog = await findCatalog(dependencies, { refresh: false }).catch(() => null);
  return findModelInfo(catalog?.lastModels ?? [], modelId) !== undefined;
}

function readModelSwitches({ settings }: Pick<ModelCatalogDependencies, 'settings'>) {
  const { disabledProviderIds, areFreeModelsEnabled } = settings.fetch();
  return { disabledProviderIds, areFreeModelsEnabled };
}

// Forgets every list of models, once a change of devaim, such as a sign-out, makes them wrong.
export function invalidateModelCatalog({ savedModelCatalog }: Pick<ModelCatalogDependencies, 'savedModelCatalog'>): void {
  cachedCatalog = null;
  savedModelCatalog.clear();
}

// The models for a check that must not wait, such as before an agent starts. It gets the last list known. When the check
// fails on it, it gets the one that OpenCode gives now.
export async function fetchModelCatalogForCheck(
  dependencies: ModelCatalogDependencies,
  isSatisfied: (models: ModelInfo[]) => boolean,
): Promise<ModelInfo[] | null> {
  const catalog = await findCatalog(dependencies, { refresh: false }).catch(() => null);
  if (!catalog) return null;
  const { lastModels } = catalog;
  if (lastModels && isSatisfied(lastModels)) return lastModels;
  const models = await catalog.models.catch(() => null);
  const isJustListed = models !== lastModels;
  if (!models || isJustListed) return models;
  return fetchModelCatalog(dependencies, { refresh: true }).catch(() => null);
}

// The last list known. It waits for OpenCode only when devaim knows none.
export async function fetchLastModels(dependencies: ModelCatalogDependencies): Promise<ModelInfo[]> {
  const { lastModels, models } = await findCatalog(dependencies, { refresh: false });
  return lastModels ?? models;
}

// The models that OpenCode lists now, or listed since devaim started.
export async function fetchModelCatalog(dependencies: ModelCatalogDependencies, { refresh }: { refresh: boolean }): Promise<ModelInfo[]> {
  const { models } = await findCatalog(dependencies, { refresh });
  return models;
}

async function findCatalog(dependencies: ModelCatalogDependencies, { refresh }: { refresh: boolean }): Promise<ModelCatalog> {
  const { opencode, settings, savedModelCatalog } = dependencies;
  const configContent = await buildModelListConfigContent(dependencies);
  const key = buildModelCatalogKey(configContent, settings.fetch());
  const knownCatalog = cachedCatalog?.opencode === opencode && cachedCatalog.key === key ? cachedCatalog : null;
  if (knownCatalog && !refresh) return knownCatalog;
  const catalog = {
    opencode,
    key,
    models: loadModelCatalog(dependencies, configContent, { refresh }),
    hasFailed: false,
    lastModels: knownCatalog ? knownCatalog.lastModels : findSavedModels(savedModelCatalog, key),
  };
  keepCatalog(catalog, savedModelCatalog);
  return catalog;
}

// Keeps a catalog as soon as OpenCode starts to list it, so that every caller shares it. When OpenCode fails, the one
// before comes back, unless it failed too.
function keepCatalog(catalog: ModelCatalog, savedModelCatalog: ModelCatalogStore): void {
  const previousCatalog = cachedCatalog;
  cachedCatalog = catalog;
  catalog.models.then(
    (models) => {
      catalog.lastModels = models;
      if (cachedCatalog === catalog) savedModelCatalog.save({ key: catalog.key, models });
    },
    () => {
      catalog.hasFailed = true;
      if (cachedCatalog === catalog) cachedCatalog = previousCatalog?.hasFailed ? null : previousCatalog;
    },
  );
}

function findSavedModels(savedModelCatalog: ModelCatalogStore, key: string): ModelInfo[] | null {
  const saved = savedModelCatalog.fetch();
  return saved?.key === key ? saved.models : null;
}

async function loadModelCatalog(
  dependencies: ModelCatalogDependencies,
  configContent: string,
  { refresh }: { refresh: boolean },
): Promise<ModelInfo[]> {
  const models = await dependencies.opencode.listModels(configContent, { refresh });
  return limitClaudeModelEfforts(models, dependencies.claude);
}

export async function limitClaudeModelEfforts(
  models: ModelInfo[],
  claude?: Pick<ClaudeCodeGateway, 'fetchSupportedEfforts'>,
): Promise<ModelInfo[]> {
  if (!claude?.fetchSupportedEfforts || !models.some((model) => model.providerId === CLAUDE_AGENT_PROVIDER_ID)) {
    return models;
  }
  const supportedEfforts = await claude.fetchSupportedEfforts().catch(() => null);
  return filterProviderVariants(models, CLAUDE_AGENT_PROVIDER_ID, supportedEfforts);
}
