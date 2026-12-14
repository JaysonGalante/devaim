import type { ModelInfo } from '#shared/contract';
import { h, setChildren } from './dom.ts';
import { capitalize } from './format.ts';
import { t } from './i18n.ts';

export interface ModelSelection {
  model: string | null;
  variant: string | null;
}

export function createModelPicker({
  model,
  variant,
  onChange,
}: {
  model: string | null;
  variant: string | null;
  onChange?: (selection: ModelSelection) => void;
}) {
  let models: ModelInfo[] = [];
  let selectedModel = model;
  let selectedVariant = variant;
  const modelSelect = h('select', { class: 'select', 'aria-label': t('Model'), onChange: handleModelChange });
  const effortSelect = h('select', { class: 'select select-narrow', 'aria-label': t('Effort'), onChange: handleEffortChange });
  const element = h(
    'div',
    { class: 'model-picker' },
    h('label', { class: 'field-inline' }, h('span', { class: 'field-inline-label' }, t('Model')), modelSelect),
    h('label', { class: 'field-inline' }, h('span', { class: 'field-inline-label' }, t('Effort')), effortSelect),
  );
  render();

  return {
    element,
    setModels(nextModels: ModelInfo[]): void {
      models = nextModels;
      render();
    },
    getValue: (): ModelSelection => ({ model: selectedModel, variant: selectedVariant }),
    setValue(selection: ModelSelection): void {
      selectedModel = selection.model;
      selectedVariant = selection.variant;
      render();
    },
  };

  function render(): void {
    renderModelOptions();
    renderEffortOptions();
  }

  function renderModelOptions(): void {
    const providers = Map.groupBy(models, (candidate) => candidate.providerId);
    const isSelectedModelListed = models.some((candidate) => candidate.id === selectedModel);
    setChildren(
      modelSelect,
      h('option', { value: '' }, t('OpenCode default')),
      selectedModel && !isSelectedModelListed
        ? h('option', { value: selectedModel }, t('{model} (not listed)', { model: selectedModel }))
        : null,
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
    const variants = findVariants(selectedModel);
    setChildren(
      effortSelect,
      h('option', { value: '' }, t('Default')),
      selectedVariant && !variants.includes(selectedVariant) ? h('option', { value: selectedVariant }, capitalize(selectedVariant)) : null,
      variants.map((candidate) => h('option', { value: candidate }, capitalize(candidate))),
    );
    effortSelect.value = selectedVariant ?? '';
    effortSelect.disabled = variants.length === 0 && !selectedVariant;
  }

  function handleModelChange(): void {
    selectedModel = modelSelect.value || null;
    if (!selectedVariant || !findVariants(selectedModel).includes(selectedVariant)) selectedVariant = null;
    renderEffortOptions();
    onChange?.({ model: selectedModel, variant: selectedVariant });
  }

  function handleEffortChange(): void {
    selectedVariant = effortSelect.value || null;
    onChange?.({ model: selectedModel, variant: selectedVariant });
  }

  function findVariants(modelId: string | null): string[] {
    return models.find((candidate) => candidate.id === modelId)?.variants ?? [];
  }
}

function describeProvider(providerId: string): string {
  if (providerId === 'claude-agent') return t('Claude subscription');
  if (providerId === 'anthropic') return t('Claude API');
  return providerId;
}
