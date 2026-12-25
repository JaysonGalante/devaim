import { createHash } from 'node:crypto';
import type { ModelInfo, Settings } from '#shared/contract';

const DEFAULT_VARIANT = 'default';

interface OpencodeModel {
  id: string;
  providerID: string;
  name?: string;
  variants?: Array<{ id: string }>;
  enabled?: boolean;
}

export function parseModelCatalog(models: readonly OpencodeModel[]): ModelInfo[] {
  return models
    .filter((model) => model.enabled !== false)
    .map((model) => ({
      id: `${model.providerID}/${model.id}`,
      name: model.name ?? model.id,
      providerId: model.providerID,
      variants: (model.variants ?? []).map((variant) => variant.id),
    }))
    .sort((first, second) => first.id.localeCompare(second.id));
}

// Tells the config and the settings that a list of models was made with. devaim saves it on disk, and the config holds
// keys: it is a hash.
export function buildModelCatalogKey(
  configContent: string,
  { areFreeModelsEnabled, vertexProjectId, vertexLocation }: Pick<Settings, 'areFreeModelsEnabled' | 'vertexProjectId' | 'vertexLocation'>,
): string {
  const parts = [configContent, areFreeModelsEnabled, vertexProjectId, vertexLocation];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function findModelInfo(models: ModelInfo[], modelId: string): ModelInfo | undefined {
  return models.find((candidate) => candidate.id === modelId);
}

export function filterProviderVariants(models: ModelInfo[], providerId: string, supportedVariants: readonly string[] | null): ModelInfo[] {
  if (!supportedVariants) return models;
  const allowed = new Set(supportedVariants);
  return models.map((model) =>
    model.providerId === providerId ? { ...model, variants: model.variants.filter((variant) => allowed.has(variant)) } : model,
  );
}

export function isVariantOffered(models: ModelInfo[], modelId: string, variant: string | null | undefined): boolean {
  const model = findModelInfo(models, modelId);
  return !variant || variant === DEFAULT_VARIANT || !model || model.variants.includes(variant);
}
