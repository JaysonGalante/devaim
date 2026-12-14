import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type ModelSwitches, findModelProviderId, findTurnedOffSwitch, isModelTurnedOff } from './turned-off-models.ts';

describe('findModelProviderId', () => {
  itParam(
    'finds ${value.expected} in ${value.modelId}',
    [
      { modelId: 'anthropic/claude-opus-5-5', expected: 'anthropic' },
      { modelId: 'claude-agent/opus', expected: 'claude-agent' },
      { modelId: 'google-vertex/claude-opus-5-5@default', expected: 'google-vertex' },
      { modelId: 'openrouter/anthropic/claude-sonnet-5', expected: 'openrouter' },
      { modelId: 'ollama/qwen3-coder:30b', expected: 'ollama' },
    ],
    ({ modelId, expected }) => {
      const providerId = findModelProviderId(modelId);

      assert.equal(providerId, expected);
    },
  );
});

describe('isModelTurnedOff', () => {
  it('says that a model of a provider turned off is off', () => {
    const modelList = buildModelList({ disabledProviderIds: ['anthropic', 'openrouter'] });

    const isTurnedOff = isModelTurnedOff('openrouter/anthropic/claude-sonnet-5', modelList);

    assert.equal(isTurnedOff, true);
  });

  it('keeps a model on when only another provider of the same models is off', () => {
    const modelList = buildModelList({ disabledProviderIds: ['anthropic'] });

    const isTurnedOff = isModelTurnedOff('openrouter/anthropic/claude-sonnet-5', modelList);

    assert.equal(isTurnedOff, false);
  });
});

describe('findTurnedOffSwitch', () => {
  itParam(
    'finds ${value.outcome} for ${value.label}',
    [
      {
        label: 'a free model that OpenCode no longer lists while the free models are off',
        modelId: 'opencode/big-pickle',
        modelList: buildModelList({ areFreeModelsEnabled: false }),
        outcome: 'the free models switch',
        expected: { kind: 'free-models' },
      },
      {
        label: 'a free model of OpenCode Go while the free models are off',
        modelId: 'opencode-go/glm-5',
        modelList: buildModelList({ areFreeModelsEnabled: false }),
        outcome: 'the free models switch',
        expected: { kind: 'free-models' },
      },
      {
        label: 'a paid model of an OpenCode account that OpenCode still lists while the free models are off',
        modelId: 'opencode/claude-opus-5-5',
        modelList: buildModelList({ areFreeModelsEnabled: false, modelIds: ['opencode/claude-opus-5-5'] }),
        outcome: 'no switch',
        expected: null,
      },
      {
        label: 'a free model while the free models are on',
        modelId: 'opencode/big-pickle',
        modelList: buildModelList({ areFreeModelsEnabled: true }),
        outcome: 'no switch',
        expected: null,
      },
      {
        label: 'a free model while OpenCode could not list its models',
        modelId: 'opencode/big-pickle',
        modelList: buildModelList({ areFreeModelsEnabled: false, areModelsListed: false }),
        outcome: 'no switch',
        expected: null,
      },
      {
        label: 'a model of another provider that OpenCode does not list while the free models are off',
        modelId: 'anthropic/claude-opus-5-5',
        modelList: buildModelList({ areFreeModelsEnabled: false }),
        outcome: 'no switch',
        expected: null,
      },
    ],
    ({ modelId, modelList, expected }) => {
      const turnedOffSwitch = findTurnedOffSwitch(modelId, modelList);

      assert.deepEqual(turnedOffSwitch, expected);
    },
  );

  it('names the provider turned off before the free models', () => {
    const modelList = buildModelList({ disabledProviderIds: ['opencode'], areFreeModelsEnabled: false });

    const turnedOffSwitch = findTurnedOffSwitch('opencode/big-pickle', modelList);

    assert.deepEqual(turnedOffSwitch, { kind: 'provider', providerId: 'opencode' });
  });
});

function buildModelList({
  modelIds = [],
  areModelsListed = true,
  disabledProviderIds = [],
  areFreeModelsEnabled = true,
}: {
  modelIds?: string[];
  areModelsListed?: boolean;
  disabledProviderIds?: string[];
  areFreeModelsEnabled?: boolean;
}): ModelSwitches {
  return {
    models: modelIds.map((id) => ({ id, name: id, providerId: findModelProviderId(id), variants: [] })),
    areModelsListed,
    disabledProviderIds,
    areFreeModelsEnabled,
  };
}
