import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildModelCatalogKey, filterProviderVariants, isVariantOffered, parseModelCatalog } from './model-catalog.ts';

describe('parseModelCatalog', () => {
  it('reads each model of OpenCode with its variants, sorted by id', () => {
    const answer = [
      { id: 'openai/gpt-x', providerID: 'openrouter', name: 'GPT X', variants: [], enabled: true },
      {
        id: 'claude-opus-5-5',
        providerID: 'anthropic',
        name: 'Claude Opus 5.5',
        variants: [{ id: 'high' }, { id: 'max' }],
        enabled: true,
      },
    ];

    const models = parseModelCatalog(answer);

    assert.deepEqual(models, [
      { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: ['high', 'max'] },
      { id: 'openrouter/openai/gpt-x', name: 'GPT X', providerId: 'openrouter', variants: [] },
    ]);
  });

  it('leaves out the models that OpenCode turned off', () => {
    const answer = [{ id: 'claude-opus-4', providerID: 'anthropic', name: 'Claude Opus 4', variants: [], enabled: false }];

    const models = parseModelCatalog(answer);

    assert.deepEqual(models, []);
  });
});

describe('buildModelCatalogKey', () => {
  const CONFIG = '{"providers":{"anthropic":{"settings":{"apiKey":"sk-secret"}}}}';
  const SETTINGS = { areFreeModelsEnabled: false, vertexProjectId: 'acme', vertexLocation: 'global' };

  it('is a hash, the same each time, which never shows the config', () => {
    const [first, second] = [buildModelCatalogKey(CONFIG, SETTINGS), buildModelCatalogKey(CONFIG, { ...SETTINGS })];

    assert.match(first, /^[0-9a-f]{64}$/);
    assert.equal(second, first);
  });

  itParam(
    'changes with ${value.title}',
    [
      { title: 'the config', configContent: '{}', settings: SETTINGS },
      { title: 'the free models', configContent: CONFIG, settings: { ...SETTINGS, areFreeModelsEnabled: true } },
      { title: 'the project of Vertex AI', configContent: CONFIG, settings: { ...SETTINGS, vertexProjectId: '' } },
      { title: 'the region of Vertex AI', configContent: CONFIG, settings: { ...SETTINGS, vertexLocation: 'europe-west1' } },
    ],
    ({ configContent, settings }) => {
      const key = buildModelCatalogKey(configContent, settings);

      assert.notEqual(key, buildModelCatalogKey(CONFIG, SETTINGS));
    },
  );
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

describe('filterProviderVariants', () => {
  it('keeps only the variants supported by the given provider and leaves other providers alone', () => {
    const models = [
      { id: 'claude-agent/opus', name: 'Opus 5.5', providerId: 'claude-agent', variants: ['low', 'medium', 'high', 'xhigh', 'max'] },
      { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'high', 'xhigh'] },
    ];

    const filtered = filterProviderVariants(models, 'claude-agent', ['low', 'medium', 'high', 'max']);

    assert.deepEqual(filtered, [
      { id: 'claude-agent/opus', name: 'Opus 5.5', providerId: 'claude-agent', variants: ['low', 'medium', 'high', 'max'] },
      { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'high', 'xhigh'] },
    ]);
  });

  it('returns the list unchanged when the supported variants are unknown', () => {
    const models = [{ id: 'claude-agent/opus', name: 'Opus 5.5', providerId: 'claude-agent', variants: ['low', 'xhigh'] }];

    assert.equal(filterProviderVariants(models, 'claude-agent', null), models);
  });
});
