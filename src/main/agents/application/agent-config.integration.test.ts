import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestSettings } from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { buildModelListConfigContent } from './agent-config.ts';

describe('buildModelListConfigContent', () => {
  it('denies the providers turned off, and leaves a running Ollama out while it is off', async () => {
    const settings = createTestSettings(createTemporaryDirectory());
    settings.saveDisabledProviderIds(['ollama', 'mistral']);
    const dependencies = {
      settings,
      localModels: {
        baseUrl: 'http://127.0.0.1:11434',
        isRunning: async () => true,
        listModels: async () => [generateOllamaModel({ name: 'qwen3:4b' })],
      },
    };

    const config = JSON.parse(await buildModelListConfigContent(dependencies));

    assert.deepEqual(config, {
      policies: [
        { action: 'provider.use', resource: 'ollama', effect: 'deny' },
        { action: 'websearch.use', resource: 'ollama', effect: 'deny' },
        { action: 'provider.use', resource: 'mistral', effect: 'deny' },
        { action: 'websearch.use', resource: 'mistral', effect: 'deny' },
      ],
    });
  });
});
