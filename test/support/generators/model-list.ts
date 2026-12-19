import type { ModelInfo, ModelList } from '#shared/contract';
import { generateNumber } from './sequence.ts';

// A model OpenCode lists, of a provider no switch turns off.
export function generateModelInfo(overrides: Partial<ModelInfo> = {}): ModelInfo {
  const number = generateNumber();
  const providerId = overrides.providerId ?? 'openai';
  return { id: `${providerId}/model-${number}`, name: `Model ${number}`, providerId, variants: [], ...overrides };
}

// The models the main process gives once OpenCode listed them: the providers on, the free models off.
export function generateModelList(overrides: Partial<ModelList> = {}): ModelList {
  return { models: [], areModelsListed: true, disabledProviderIds: [], providerLabels: {}, areFreeModelsEnabled: false, ...overrides };
}
