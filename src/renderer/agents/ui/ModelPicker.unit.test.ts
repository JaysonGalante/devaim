import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick, shallowRef } from 'vue';
import { createGateways, createQueryClient } from '#renderer/main.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import { connectWindowData } from '#renderer/shared/window-data.ts';
import type { ModelList } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import { type ModelSelection, NO_MODELS } from '../domain/model-choices.ts';
import ModelPicker from './ModelPicker.vue';

// The old picker renders its texts in the language of the app, which it reads from the window data.
connectWindowData({ queryClient: createQueryClient(), ...createGateways(createFakeDevaim()) });

const GPT = generateModelInfo({ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'medium', 'high'] });
const OPUS = generateModelInfo({
  id: 'anthropic/claude-opus-5-5',
  name: 'Claude Opus 5.5',
  providerId: 'anthropic',
  variants: ['high', 'max'],
});
const HAIKU = generateModelInfo({ id: 'claude-agent/haiku', name: 'Haiku 5.5', providerId: 'claude-agent', variants: [] });
const LISTED = generateModelList({ models: [GPT, OPUS, HAIKU] });

describe('ModelPicker', () => {
  it('shows the model and its effort in the window language, with the models by provider and the efforts of the model', () => {
    renderPicker({ model: 'openai/gpt-5', variant: 'medium' }, LISTED, { language: 'fr' });

    expect(readPicker('Modèle', 'Effort')).toEqual({
      models: [
        'Par défaut (OpenCode)',
        { group: 'openai', options: ['GPT-5'] },
        { group: 'Claude API', options: ['Claude Opus 5.5'] },
        { group: 'Abonnement Claude', options: ['Haiku 5.5'] },
      ],
      model: 'openai/gpt-5',
      efforts: ['Par défaut', 'Low', 'Medium', 'High'],
      effort: 'medium',
      isEffortOff: false,
      description: null,
    });
  });

  it('gives the model the user picks, with the effort only when the new model offers it', async () => {
    const { picks } = renderPicker({ model: 'openai/gpt-5', variant: 'high' }, LISTED);

    await userEvent.selectOptions(findModel(), 'Claude Opus 5.5');
    await userEvent.selectOptions(findModel(), 'Haiku 5.5');

    expect({ picks, efforts: readPicker().efforts, isEffortOff: readPicker().isEffortOff }).toEqual({
      picks: [
        { model: 'anthropic/claude-opus-5-5', variant: 'high' },
        { model: 'claude-agent/haiku', variant: null },
      ],
      efforts: ['Default'],
      isEffortOff: true,
    });
  });

  it('gives a new model with the effort it shows, not an effort the listed model did not offer', async () => {
    const { picks } = renderPicker({ model: 'anthropic/claude-opus-5-5', variant: 'low' }, LISTED);

    await userEvent.selectOptions(findModel(), 'GPT-5');

    expect({ picks, effort: readPicker().effort }).toEqual({ picks: [{ model: 'openai/gpt-5', variant: null }], effort: '' });
  });

  it('gives the effort the user picks, and the default effort as none', async () => {
    const { picks } = renderPicker({ model: 'openai/gpt-5', variant: null }, LISTED);

    await userEvent.selectOptions(findEffort(), 'High');
    await userEvent.selectOptions(findEffort(), 'Default');

    expect(picks).toEqual([
      { model: 'openai/gpt-5', variant: 'high' },
      { model: 'openai/gpt-5', variant: null },
    ]);
  });

  it('shows the default effort for an effort the listed model does not offer, without giving a change of its own', async () => {
    const { picks, setModelList } = renderPicker({ model: 'anthropic/claude-opus-5-5', variant: 'low' }, NO_MODELS);
    const beforeListing = readPicker();

    setModelList(LISTED);
    await nextTick();

    expect({ beforeListing: { effort: beforeListing.effort, efforts: beforeListing.efforts }, effort: readPicker().effort, picks }).toEqual(
      {
        beforeListing: { effort: 'low', efforts: ['Default', 'Low'] },
        effort: '',
        picks: [],
      },
    );
  });

  it('warns that a model OpenCode no longer lists is not available, in a text that describes the model list', () => {
    renderPicker({ model: 'openai/gpt-4o', variant: 'high' }, LISTED);

    expect(readPicker()).toEqual({
      models: [
        'OpenCode default',
        'openai/gpt-4o (not listed)',
        { group: 'openai', options: ['GPT-5'] },
        { group: 'Claude API', options: ['Claude Opus 5.5'] },
        { group: 'Claude subscription', options: ['Haiku 5.5'] },
      ],
      model: 'openai/gpt-4o',
      efforts: ['Default', 'High'],
      effort: 'high',
      isEffortOff: false,
      description: 'openai/gpt-4o is not available. Pick another model.',
    });
  });

  it('keeps a model OpenCode does not list in the list while the user tries others, until the models or the selection change', async () => {
    const { setSelection, setModelList } = renderPicker({ model: 'openai/gpt-4o', variant: null }, LISTED);

    await userEvent.selectOptions(findModel(), 'GPT-5');
    const afterPick = { models: readPicker().models.slice(0, 2), description: readPicker().description };
    await userEvent.selectOptions(findModel(), 'openai/gpt-4o (not listed)');
    const backToIt = readPicker().model;
    setModelList(generateModelList({ models: [GPT, OPUS, HAIKU] }));
    await nextTick();
    const afterListing = readPicker().models.slice(0, 2);
    setSelection({ model: 'openai/gpt-4o', variant: null });
    await nextTick();
    setSelection({ model: 'openai/gpt-5', variant: null });
    await nextTick();

    expect({ afterPick, backToIt, afterListing, afterSelection: readPicker().models.slice(0, 2) }).toEqual({
      afterPick: { models: ['OpenCode default', 'openai/gpt-4o (not listed)'], description: null },
      backToIt: 'openai/gpt-4o',
      afterListing: ['OpenCode default', 'openai/gpt-4o (not listed)'],
      afterSelection: ['OpenCode default', { group: 'openai', options: ['GPT-5'] }],
    });
  });

  it.each<{ label: string; change: (picker: ReturnType<typeof renderPicker>) => void }>([
    {
      label: 'the models are listed again',
      change: ({ setModelList }) => {
        setModelList(generateModelList({ models: [GPT, OPUS, HAIKU] }));
      },
    },
    {
      label: 'the screen gives the same selection back afresh, as the settings once saved',
      change: ({ setSelection }) => {
        setSelection({ model: 'openai/gpt-5', variant: null });
      },
    },
    {
      label: 'the screen gives the model the user picked with another effort',
      change: ({ setSelection }) => {
        setSelection({ model: 'openai/gpt-5', variant: 'high' });
      },
    },
  ])('drops a model OpenCode does not list from the list, once the user picked another and $label', async ({ change }) => {
    const picker = renderPicker({ model: 'openai/gpt-4o', variant: null }, LISTED);
    await userEvent.selectOptions(findModel(), 'GPT-5');
    const afterPick = readPicker().models.slice(0, 2);

    change(picker);
    await nextTick();

    expect({ afterPick, afterChange: readPicker().models.slice(0, 2) }).toEqual({
      afterPick: ['OpenCode default', 'openai/gpt-4o (not listed)'],
      afterChange: ['OpenCode default', { group: 'openai', options: ['GPT-5'] }],
    });
  });

  it.each<{ label: string; selection: ModelSelection; modelList: ModelList }>([
    { label: 'before OpenCode lists the models', selection: { model: 'openai/gpt-5', variant: 'high' }, modelList: NO_MODELS },
    { label: 'a listed model and its effort', selection: { model: 'openai/gpt-5', variant: 'medium' }, modelList: LISTED },
    { label: "OpenCode's default model", selection: { model: null, variant: null }, modelList: LISTED },
    { label: 'a model with no effort', selection: { model: 'claude-agent/haiku', variant: null }, modelList: LISTED },
    {
      label: 'an effort the listed model does not offer',
      selection: { model: 'anthropic/claude-opus-5-5', variant: 'low' },
      modelList: LISTED,
    },
    { label: 'a model OpenCode no longer lists', selection: { model: 'openai/gpt-4o', variant: 'high' }, modelList: LISTED },
    {
      label: 'a model whose provider is turned off',
      selection: { model: 'openai/gpt-5', variant: null },
      modelList: generateModelList({ models: [OPUS], disabledProviderIds: ['openai'] }),
    },
  ])('draws the markup of the old picker, with its label tied to each list, for $label', ({ selection, modelList }) => {
    const legacy = createModelPicker(selection);
    legacy.setModelList(modelList);
    const { container } = renderPicker(selection, modelList);
    const vue = container.querySelector('.model-picker');
    if (!vue) throw new Error('The picker drew nothing.');

    expect({ markup: describeMarkup(vue, withoutWiring), values: readValues(vue), given: legacy.getValue() }).toEqual({
      markup: describeMarkup(legacy.element, withoutWiring),
      values: readValues(legacy.element),
      given: readShownSelection(vue),
    });
  });

  it('draws the markup of the old picker after the user picks another model, then an effort', async () => {
    const selection = { model: 'openai/gpt-4o', variant: 'high' };
    const legacy = createModelPicker(selection);
    legacy.setModelList(LISTED);
    document.body.append(legacy.element);
    const { container } = renderPicker(selection, LISTED);
    const vue = container.querySelector<HTMLElement>('.model-picker');
    if (!vue) throw new Error('The picker drew nothing.');
    const [legacyModel] = legacy.element.querySelectorAll('select');
    if (!legacyModel) throw new Error('The old picker drew no model list.');

    const [, legacyEffort] = legacy.element.querySelectorAll('select');
    if (!legacyEffort) throw new Error('The old picker drew no effort list.');

    await userEvent.selectOptions(legacyModel, 'GPT-5');
    await userEvent.selectOptions(within(vue).getByRole('combobox', { name: 'Model' }), 'GPT-5');
    const afterModel = { markup: describeMarkup(vue, withoutWiring), values: readValues(vue), given: readShownSelection(vue) };
    const legacyAfterModel = {
      markup: describeMarkup(legacy.element, withoutWiring),
      values: readValues(legacy.element),
      given: legacy.getValue(),
    };
    await userEvent.selectOptions(legacyEffort, 'Medium');
    await userEvent.selectOptions(within(vue).getByRole('combobox', { name: 'Effort' }), 'Medium');

    expect({
      afterModel,
      afterEffort: { markup: describeMarkup(vue, withoutWiring), values: readValues(vue), given: readShownSelection(vue) },
    }).toEqual({
      afterModel: legacyAfterModel,
      afterEffort: { markup: describeMarkup(legacy.element, withoutWiring), values: readValues(legacy.element), given: legacy.getValue() },
    });
    legacy.element.remove();
  });

  it('has no accessibility violations, with its warning shown', async () => {
    const { container } = renderPicker({ model: 'openai/gpt-4o', variant: null }, LISTED);

    expect(await listAxeViolations(container)).toEqual([]);
  });
});

// The old picker names each list by its aria-label and the label around it; the Vue one ties the label to the list.
// The two give each list the same name. Ids differ from one picker to the next.
function withoutWiring(name: string, value: string): string | null {
  if (['id', 'for', 'aria-label'].includes(name)) return null;
  return name === 'aria-describedby' ? 'the warning' : value;
}

// The selection a picker shows, as the old picker gives it with getValue().
function readShownSelection(picker: Element): ModelSelection {
  const { model, effort } = readValues(picker);
  return { model: model || null, variant: effort || null };
}

function readValues(picker: Element) {
  const [model, effort] = picker.querySelectorAll('select');
  return { model: model?.value, effort: effort?.value };
}

function renderPicker(initial: ModelSelection, initialModelList: ModelList, options: { language?: 'en' | 'fr' } = {}) {
  const selection = shallowRef(initial);
  const modelList = shallowRef(initialModelList);
  const picks: ModelSelection[] = [];
  const Host = defineComponent(
    () => () =>
      h(ModelPicker, {
        modelValue: selection.value,
        modelList: modelList.value,
        'onUpdate:modelValue': (next: ModelSelection) => {
          picks.push(next);
          selection.value = next;
        },
      }),
  );
  const { container } = renderComponent(Host, {}, options);
  return {
    container,
    picks,
    setSelection: (next: ModelSelection) => {
      selection.value = next;
    },
    setModelList: (next: ModelList) => {
      modelList.value = next;
    },
  };
}

function findModel(name = 'Model') {
  return screen.getByRole<HTMLSelectElement>('combobox', { name });
}

function findEffort(name = 'Effort') {
  return screen.getByRole<HTMLSelectElement>('combobox', { name });
}

function readPicker(modelName = 'Model', effortName = 'Effort') {
  const model = findModel(modelName);
  const effort = findEffort(effortName);
  const describedBy = model.getAttribute('aria-describedby');
  return {
    models: [...model.children].map((child) =>
      child instanceof HTMLOptGroupElement
        ? { group: child.label, options: [...child.children].map((option) => option.textContent) }
        : child.textContent,
    ),
    model: model.value,
    efforts: [...effort.options].map((option) => option.textContent),
    effort: effort.value,
    isEffortOff: effort.disabled,
    description: describedBy ? (document.getElementById(describedBy)?.textContent ?? null) : null,
  };
}
