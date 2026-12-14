import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildConfigModelChanges, convertLegacyModelId } from './legacy-model-ids.ts';

describe('convertLegacyModelId', () => {
  itParam(
    'gives ${value.expected} for ${value.modelId}',
    [
      { modelId: 'google-vertex-anthropic/claude-sonnet-5-5@default', expected: 'google-vertex/claude-sonnet-5-5@default' },
      { modelId: 'azure-cognitive-services/gpt-6.2-astra', expected: 'azure/gpt-6.2-astra' },
      { modelId: 'google-vertex/gemini-4-neon', expected: 'google-vertex/gemini-4-neon' },
      { modelId: 'openrouter/google-vertex-anthropic/claude', expected: 'openrouter/google-vertex-anthropic/claude' },
      { modelId: 'google-vertex-anthropic', expected: 'google-vertex-anthropic' },
    ],
    ({ modelId, expected }) => {
      const converted = convertLegacyModelId(modelId);

      assert.equal(converted, expected);
    },
  );
});

describe('buildConfigModelChanges', () => {
  it('renames the default and the small model of an OpenCode config, and nothing else', () => {
    const config = { model: 'google-vertex-anthropic/claude-opus-5-5@default', small_model: 'openai/gpt-5-nano', agent: {} };

    const changes = buildConfigModelChanges(config);

    assert.deepEqual(changes, { model: 'google-vertex/claude-opus-5-5@default' });
  });
});
