import { describe, expect, it } from 'vitest';
import { joinTexts, text } from '#shared/i18n/text.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import {
  NO_MODELS,
  chooseModel,
  describeModelChoices,
  describeSelection,
  describeTurnedOffModel,
  isSelectionUnavailable,
  normalizeVariant,
} from './model-choices.ts';

const GPT = generateModelInfo({ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'medium', 'high'] });
const OPUS = generateModelInfo({
  id: 'anthropic/claude-opus-5-5',
  name: 'Claude Opus 5.5',
  providerId: 'anthropic',
  variants: ['high', 'max'],
});
const HAIKU = generateModelInfo({ id: 'claude-agent/haiku', name: 'Haiku 5.5', providerId: 'claude-agent', variants: [] });
const MINI = generateModelInfo({ id: 'openai/gpt-5-mini', name: 'GPT-5 mini', providerId: 'openai', variants: ['low'] });
const LISTED = generateModelList({ models: [GPT, OPUS, HAIKU, MINI] });
const DEFAULT_MODEL = { value: '', label: text('shared.modelPicker.openCodeDefault') };
const DEFAULT_EFFORT = { value: '', label: text('shared.modelPicker.defaultEffort') };
const CLAUDE_PLAN = text('domain.providers.claudeAgent.label');

describe('describeModelChoices', () => {
  it('lists the models by provider in the order OpenCode lists them, under the name of each provider', () => {
    const choices = describeModelChoices({ model: null, variant: null }, LISTED);

    expect(choices).toEqual({
      selection: { model: null, variant: null },
      models: [DEFAULT_MODEL],
      modelGroups: [
        {
          label: 'openai',
          options: [
            { value: 'openai/gpt-5', label: 'GPT-5' },
            { value: 'openai/gpt-5-mini', label: 'GPT-5 mini' },
          ],
        },
        { label: 'Claude API', options: [{ value: 'anthropic/claude-opus-5-5', label: 'Claude Opus 5.5' }] },
        { label: CLAUDE_PLAN, options: [{ value: 'claude-agent/haiku', label: 'Haiku 5.5' }] },
      ],
      efforts: [DEFAULT_EFFORT],
      isEffortOff: true,
      warning: null,
    });
  });

  it('offers the efforts of the selected model, each capitalized after the default one', () => {
    const choices = describeModelChoices({ model: 'openai/gpt-5', variant: 'medium' }, LISTED);

    expect({ selection: choices.selection, models: choices.models, efforts: choices.efforts, isEffortOff: choices.isEffortOff }).toEqual({
      selection: { model: 'openai/gpt-5', variant: 'medium' },
      models: [DEFAULT_MODEL],
      efforts: [DEFAULT_EFFORT, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }],
      isEffortOff: false,
    });
  });

  it('drops an effort the listed model does not offer, and turns the efforts off for a model with none', () => {
    const dropped = describeModelChoices({ model: 'anthropic/claude-opus-5-5', variant: 'low' }, LISTED);
    const none = describeModelChoices({ model: 'claude-agent/haiku', variant: 'high' }, LISTED);

    expect({
      dropped: { selection: dropped.selection, efforts: dropped.efforts.map(({ value }) => value) },
      none: { selection: none.selection, efforts: none.efforts, isEffortOff: none.isEffortOff },
    }).toEqual({
      dropped: { selection: { model: 'anthropic/claude-opus-5-5', variant: null }, efforts: ['', 'high', 'max'] },
      none: { selection: { model: 'claude-agent/haiku', variant: null }, efforts: [DEFAULT_EFFORT], isEffortOff: true },
    });
  });

  it('keeps the selected model and its effort, without a warning, until OpenCode lists the models', () => {
    const choices = describeModelChoices({ model: 'openai/gpt-5', variant: 'high' }, NO_MODELS);

    expect(choices).toEqual({
      selection: { model: 'openai/gpt-5', variant: 'high' },
      models: [DEFAULT_MODEL, { value: 'openai/gpt-5', label: text('shared.modelPicker.notListed', { model: 'openai/gpt-5' }) }],
      modelGroups: [],
      efforts: [DEFAULT_EFFORT, { value: 'high', label: 'High' }],
      isEffortOff: false,
      warning: null,
    });
  });

  it('keeps a model OpenCode no longer lists, with its effort, and warns that it is not available', () => {
    const choices = describeModelChoices({ model: 'openai/gpt-4o', variant: 'high' }, LISTED);

    expect({ selection: choices.selection, models: choices.models, efforts: choices.efforts, warning: choices.warning }).toEqual({
      selection: { model: 'openai/gpt-4o', variant: 'high' },
      models: [DEFAULT_MODEL, { value: 'openai/gpt-4o', label: text('shared.modelPicker.notListed', { model: 'openai/gpt-4o' }) }],
      efforts: [DEFAULT_EFFORT, { value: 'high', label: 'High' }],
      warning: text('shared.modelPicker.unavailable', { model: 'openai/gpt-4o' }),
    });
  });

  it('names a model whose provider is turned off, and says which switch to turn back on', () => {
    const modelList = generateModelList({
      models: [GPT],
      disabledProviderIds: ['claude-agent'],
      providerLabels: { 'claude-agent': CLAUDE_PLAN },
    });

    const choices = describeModelChoices({ model: 'claude-agent/opus', variant: null }, modelList);

    expect({ models: choices.models, warning: choices.warning }).toEqual({
      models: [DEFAULT_MODEL, { value: 'claude-agent/opus', label: text('shared.modelPicker.turnedOff', { model: 'claude-agent/opus' }) }],
      warning: text('shared.turnedOffModel.modelOff', { model: 'claude-agent/opus', provider: CLAUDE_PLAN }),
    });
  });

  it.each([
    { label: 'the default effort OpenCode names default', variant: 'default', expected: null },
    { label: 'no effort', variant: null, expected: null },
  ])('selects $label as the default effort', ({ variant, expected }) => {
    expect(describeModelChoices({ model: 'openai/gpt-5', variant }, LISTED).selection).toEqual({
      model: 'openai/gpt-5',
      variant: expected,
    });
  });
});

describe('chooseModel', () => {
  it.each([
    { label: 'keeps an effort the new model offers', model: 'anthropic/claude-opus-5-5', variant: 'high', expected: 'high' },
    { label: 'drops an effort the new model does not offer', model: 'anthropic/claude-opus-5-5', variant: 'low', expected: null },
    { label: 'drops the effort for a model OpenCode does not list', model: 'openai/gpt-4o', variant: 'high', expected: null },
    { label: "drops the effort for OpenCode's default model", model: null, variant: 'high', expected: null },
  ])('$label', ({ model, variant, expected }) => {
    expect(chooseModel({ model: 'openai/gpt-5', variant }, model, LISTED)).toEqual({ model, variant: expected });
  });
});

describe('isSelectionUnavailable', () => {
  it.each([
    { label: "OpenCode's default model", selection: { model: null, variant: null }, modelList: LISTED, expected: false },
    { label: 'a listed model and effort', selection: { model: 'openai/gpt-5', variant: 'low' }, modelList: LISTED, expected: false },
    {
      label: 'a listed model at its default effort',
      selection: { model: 'openai/gpt-5', variant: 'default' },
      modelList: LISTED,
      expected: false,
    },
    {
      label: 'an effort the model does not offer',
      selection: { model: 'openai/gpt-5', variant: 'max' },
      modelList: LISTED,
      expected: true,
    },
    { label: 'a model OpenCode no longer lists', selection: { model: 'openai/gpt-4o', variant: null }, modelList: LISTED, expected: true },
    {
      label: 'any model until OpenCode lists them',
      selection: { model: 'openai/gpt-4o', variant: 'max' },
      modelList: NO_MODELS,
      expected: false,
    },
    {
      label: 'a model whose provider is turned off, even before OpenCode lists them',
      selection: { model: 'openai/gpt-5', variant: null },
      modelList: { ...NO_MODELS, disabledProviderIds: ['openai'] },
      expected: true,
    },
  ])('says whether $label cannot run', ({ selection, modelList, expected }) => {
    expect(isSelectionUnavailable(selection, modelList)).toBe(expected);
  });
});

describe('describeSelection', () => {
  it.each([
    { selection: { model: 'anthropic/claude-opus-5-5', variant: 'high' }, expected: ['Claude Opus 5.5', 'High'] },
    { selection: { model: 'openai/gpt-5', variant: null }, expected: ['GPT-5'] },
    { selection: { model: 'openai/gpt-5', variant: 'max' }, expected: ['GPT-5'] },
    { selection: { model: null, variant: null }, expected: [text('shared.modelPicker.openCodeDefault')] },
    { selection: { model: 'openai/gone', variant: null }, expected: [text('shared.modelPicker.notListed', { model: 'openai/gone' })] },
  ])('says $selection in a few words, without an effort that the model does not offer', ({ selection, expected }) => {
    expect(describeSelection(selection, LISTED)).toEqual(joinTexts(expected, ' · '));
  });
});

describe('describeTurnedOffModel', () => {
  it.each([
    { label: 'a model of a provider that is on', modelId: 'openai/gpt-5', modelList: LISTED, expected: null },
    {
      label: 'a model of a provider turned off, by the name of the provider',
      modelId: 'claude-agent/opus',
      modelList: generateModelList({ disabledProviderIds: ['claude-agent'], providerLabels: { 'claude-agent': CLAUDE_PLAN } }),
      expected: text('shared.turnedOffModel.modelOff', { model: 'claude-agent/opus', provider: CLAUDE_PLAN }),
    },
    {
      label: 'a model of a provider turned off without a name, by its id',
      modelId: 'mistral/large',
      modelList: generateModelList({ disabledProviderIds: ['mistral'] }),
      expected: text('shared.turnedOffModel.modelOff', { model: 'mistral/large', provider: 'mistral' }),
    },
    {
      label: 'a free model of OpenCode while the free models are off',
      modelId: 'opencode/deepseek-v4.1-flash-fast',
      modelList: LISTED,
      expected: text('shared.turnedOffModel.freeModelsOff', { model: 'opencode/deepseek-v4.1-flash-fast' }),
    },
  ])('says why $label is turned off', ({ modelId, modelList, expected }) => {
    expect(describeTurnedOffModel(modelId, modelList)).toEqual(expected);
  });
});

describe('normalizeVariant', () => {
  it.each([
    { variant: 'default', expected: null },
    { variant: null, expected: null },
    { variant: '', expected: null },
    { variant: 'high', expected: 'high' },
  ])('gives $expected for $variant', ({ variant, expected }) => {
    expect(normalizeVariant(variant)).toBe(expected);
  });
});
