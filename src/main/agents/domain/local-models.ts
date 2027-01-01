import type { OllamaModel } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

const MODEL_NAME = /^[\w.\-/:]+$/;

export const LOCAL_PROVIDER_ID = 'ollama';

export function assertLocalModelName(name: string): void {
  if (!MODEL_NAME.test(name)) throw new UserFacingError('errors.localModels.invalidName', { name });
}

export function buildLocalProviders(models: OllamaModel[], baseUrl: string): Record<string, unknown> {
  if (models.length === 0) return {};
  return {
    [LOCAL_PROVIDER_ID]: {
      name: 'Ollama (local)',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: `${baseUrl}/v1` },
      models: Object.fromEntries(models.map((model) => [model.name, { name: `${model.name} (local)` }])),
    },
  };
}
