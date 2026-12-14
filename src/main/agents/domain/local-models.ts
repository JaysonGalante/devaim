import type { OllamaModel } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

const MODEL_NAME = /^[\w.\-/:]+$/;

export function assertLocalModelName(name: string): void {
  if (!MODEL_NAME.test(name)) throw new UserFacingError('Invalid model name {name}.', { name });
}

export function buildLocalProviders(models: OllamaModel[], baseUrl: string): Record<string, unknown> {
  if (models.length === 0) return {};
  return {
    ollama: {
      name: 'Ollama (local)',
      settings: { baseURL: `${baseUrl}/v1` },
      models: Object.fromEntries(models.map((model) => [model.name, { name: `${model.name} (local)` }])),
    },
  };
}
