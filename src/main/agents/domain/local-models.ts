import type { OllamaModel } from '../../../shared/contract/agents.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import type { ProviderConfig } from './opencode-config.ts';

const MODEL_NAME = /^[\w.\-/:]+$/;

export function assertLocalModelName(name: string): void {
  if (!MODEL_NAME.test(name)) throw new UserFacingError('Invalid model name {name}.', { name });
}

export function buildLocalProviderConfig(models: OllamaModel[], baseUrl: string): ProviderConfig {
  if (models.length === 0) return {};
  return {
    provider: {
      ollama: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Ollama (local)',
        options: { baseURL: `${baseUrl}/v1` },
        models: Object.fromEntries(models.map((model) => [model.name, { name: `${model.name} (local)` }])),
      },
    },
  };
}
