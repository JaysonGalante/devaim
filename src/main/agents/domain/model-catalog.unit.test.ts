import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { isVariantOffered, parseModelCatalog } from './model-catalog.ts';

describe('parseModelCatalog', () => {
  it('reads each model of OpenCode with its variants, sorted by id', () => {
    const output = JSON.stringify({
      location: { directory: '/Users/demo' },
      data: [
        { id: 'openai/gpt-x', providerID: 'openrouter', name: 'GPT X', variants: [], enabled: true },
        {
          id: 'claude-opus-5-5',
          providerID: 'anthropic',
          name: 'Claude Opus 5.5',
          variants: [{ id: 'high' }, { id: 'max' }],
          enabled: true,
        },
      ],
    });

    const models = parseModelCatalog(output);

    assert.deepEqual(models, [
      { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: ['high', 'max'] },
      { id: 'openrouter/openai/gpt-x', name: 'GPT X', providerId: 'openrouter', variants: [] },
    ]);
  });

  it('leaves out the models that OpenCode turned off', () => {
    const output = JSON.stringify({
      data: [{ id: 'claude-opus-4', providerID: 'anthropic', name: 'Claude Opus 4', variants: [], enabled: false }],
    });

    const models = parseModelCatalog(output);

    assert.deepEqual(models, []);
  });
});

describe('isVariantOffered', () => {
  const MODELS = [
    { id: 'anthropic/claude-opus-4-5', name: 'Claude Opus 4.5', providerId: 'anthropic', variants: ['low', 'medium', 'high'] },
  ];

  itParam(
    'answers ${value.expected} for ${value.label}',
    [
      { label: 'an effort that the model offers', modelId: 'anthropic/claude-opus-4-5', variant: 'high', expected: true },
      { label: 'an effort that the model no longer offers', modelId: 'anthropic/claude-opus-4-5', variant: 'max', expected: false },
      { label: 'the default effort', modelId: 'anthropic/claude-opus-4-5', variant: null, expected: true },
      { label: 'a model missing from the list, which it cannot judge', modelId: 'openai/gpt-5', variant: 'max', expected: true },
    ],
    ({ modelId, variant, expected }) => {
      const isOffered = isVariantOffered(MODELS, modelId, variant);

      assert.equal(isOffered, expected);
    },
  );
});
