import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { assertLocalModelName, buildLocalProviders } from './local-models.ts';

describe('assertLocalModelName', () => {
  it('accepts a model name with a namespace and a tag', () => {
    const act = () => assertLocalModelName('library/qwen3-coder:30b');

    assert.doesNotThrow(act);
  });

  it('refuses a model name that could break the command', () => {
    const act = () => assertLocalModelName('qwen; rm -rf /');

    assert.throws(act);
  });
});

describe('buildLocalProviders', () => {
  it('adds no provider without downloaded models', () => {
    const providers = buildLocalProviders([], 'http://127.0.0.1:11434');

    assert.deepEqual(providers, {});
  });

  it('points the Ollama provider of OpenCode to the local server, with a name per downloaded model', () => {
    const providers = buildLocalProviders([generateOllamaModel({ name: 'qwen3-coder:30b' })], 'http://127.0.0.1:11434');

    assert.deepEqual(providers, {
      ollama: {
        name: 'Ollama (local)',
        package: 'aisdk:@ai-sdk/openai-compatible',
        settings: { baseURL: 'http://127.0.0.1:11434/v1' },
        models: { 'qwen3-coder:30b': { name: 'qwen3-coder:30b (local)' } },
      },
    });
  });
});
