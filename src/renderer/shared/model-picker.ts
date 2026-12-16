import type { ModelList } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { isModelTurnedOff } from '#shared/turned-off-models.ts';
import { h, setChildren, setText } from './dom.ts';
import { capitalize } from './format.ts';
import { describeTurnedOffModel } from './turned-off-model.ts';

export interface ModelSelection {
  model: string | null;
  variant: string | null;
}

let pickerCount = 0;

export function createModelPicker({
  model,
  variant,
  onChange,
}: {
  model: string | null;
  variant: string | null;
  onChange?: (selection: ModelSelection) => void;
}) {
  let modelList: ModelList = {
    models: [],
    areModelsListed: false,
    disabledProviderIds: [],
    providerLabels: {},
    areFreeModelsEnabled: false,
  };
  let selectedModel = model;
  let selectedVariant = normalizeVariant(variant);
  pickerCount += 1;
  const turnedOffWarning = h('p', { id: `model-picker-warning-${pickerCount}`, class: 'model-warning', hidden: true });
  const modelSelect = h('select', { class: 'select', 'aria-label': text('shared.modelPicker.model'), onChange: handleModelChange });
  const effortSelect = h('select', {
    class: 'select select-narrow',
    'aria-label': text('shared.modelPicker.effort'),
    onChange: handleEffortChange,
  });
  const element = h(
    'div',
    { class: 'model-picker' },
    h('label', { class: 'field-inline' }, h('span', { class: 'field-inline-label' }, text('shared.modelPicker.model')), modelSelect),
    h('label', { class: 'field-inline' }, h('span', { class: 'field-inline-label' }, text('shared.modelPicker.effort')), effortSelect),
    turnedOffWarning,
  );
  render();

  return {
    element,
    setModelList(nextModelList: ModelList): void {
      modelList = nextModelList;
      render();
    },
    isTurnedOff: (modelId: string | null): boolean => modelId !== null && isModelTurnedOff(modelId, modelList),
    isUnavailable: (selection: ModelSelection): boolean => isSelectionUnavailable(selection),
    getValue: (): ModelSelection => ({ model: selectedModel, variant: selectedVariant }),
    setValue(selection: ModelSelection): void {
      selectedModel = selection.model;
      selectedVariant = normalizeVariant(selection.variant);
      render();
    },
  };

  function render(): void {
    renderModelOptions();
    renderEffortOptions();
    renderTurnedOffWarning();
  }

  function renderModelOptions(): void {
    const providers = Map.groupBy(modelList.models, (candidate) => candidate.providerId);
    const isSelectedModelListed = modelList.models.some((candidate) => candidate.id === selectedModel);
    setChildren(
      modelSelect,
      h('option', { value: '' }, text('shared.modelPicker.openCodeDefault')),
      selectedModel && !isSelectedModelListed ? h('option', { value: selectedModel }, describeUnlistedModel(selectedModel)) : null,
      [...providers].map(([providerId, providerModels]) =>
        h(
          'optgroup',
          { label: describeProvider(providerId) },
          providerModels.map((candidate) => h('option', { value: candidate.id }, candidate.name)),
        ),
      ),
    );
    modelSelect.value = selectedModel ?? '';
  }

  function renderEffortOptions(): void {
    const listedModel = findListedModel(selectedModel);
    const variants = listedModel?.variants ?? [];
    if (modelList.areModelsListed && listedModel && selectedVariant && !variants.includes(selectedVariant)) {
      selectedVariant = null;
    }
    const keepUnlistedVariant = Boolean(
      selectedVariant && !variants.includes(selectedVariant) && (!modelList.areModelsListed || !listedModel),
    );
    setChildren(
      effortSelect,
      h('option', { value: '' }, text('shared.modelPicker.defaultEffort')),
      keepUnlistedVariant && selectedVariant ? h('option', { value: selectedVariant }, capitalize(selectedVariant)) : null,
      variants.map((candidate) => h('option', { value: candidate }, capitalize(candidate))),
    );
    effortSelect.value = selectedVariant ?? '';
    effortSelect.disabled = variants.length === 0 && !keepUnlistedVariant;
  }

  function renderTurnedOffWarning(): void {
    const warning = describeModelWarning(selectedModel);
    setText(turnedOffWarning, warning ?? '');
    turnedOffWarning.hidden = !warning;
    if (warning) modelSelect.setAttribute('aria-describedby', turnedOffWarning.id);
    else modelSelect.removeAttribute('aria-describedby');
  }

  function describeModelWarning(modelId: string | null): Text | null {
    if (!modelId) return null;
    const turnedOff = describeTurnedOffModel(modelId, modelList);
    if (turnedOff) return turnedOff;
    if (modelList.areModelsListed && !findListedModel(modelId)) {
      return text('shared.modelPicker.unavailable', { model: modelId });
    }
    return null;
  }

  function isSelectionUnavailable({ model: modelId, variant: variantId }: ModelSelection): boolean {
    if (!modelId) return false;
    if (isModelTurnedOff(modelId, modelList)) return true;
    if (!modelList.areModelsListed) return false;
    const listedModel = findListedModel(modelId);
    if (!listedModel) return true;
    const normalizedVariant = normalizeVariant(variantId);
    return Boolean(normalizedVariant && !listedModel.variants.includes(normalizedVariant));
  }

  function findListedModel(modelId: string | null) {
    return modelId ? modelList.models.find((candidate) => candidate.id === modelId) : undefined;
  }

  function describeUnlistedModel(modelId: string): Text {
    return isModelTurnedOff(modelId, modelList)
      ? text('shared.modelPicker.turnedOff', { model: modelId })
      : text('shared.modelPicker.notListed', { model: modelId });
  }

  function handleModelChange(): void {
    selectedModel = modelSelect.value || null;
    if (!selectedVariant || !findVariants(selectedModel).includes(selectedVariant)) selectedVariant = null;
    renderEffortOptions();
    renderTurnedOffWarning();
    onChange?.({ model: selectedModel, variant: selectedVariant });
  }

  function handleEffortChange(): void {
    selectedVariant = effortSelect.value || null;
    onChange?.({ model: selectedModel, variant: selectedVariant });
  }

  function findVariants(modelId: string | null): string[] {
    return modelList.models.find((candidate) => candidate.id === modelId)?.variants ?? [];
  }
}

function normalizeVariant(variant: string | null): string | null {
  return variant && variant !== 'default' ? variant : null;
}

function describeProvider(providerId: string): Text | string {
  if (providerId === 'claude-agent') return text('domain.providers.claudeAgent.label');
  if (providerId === 'anthropic') return 'Claude API';
  return providerId;
}
