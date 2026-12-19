import {
  type ModelChoice,
  type ModelChoices,
  type ModelSelection,
  NO_MODELS,
  chooseModel,
  describeModelChoices,
  isSelectionUnavailable,
  normalizeVariant,
} from '#renderer/agents/index.ts';
import type { ModelList } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { isModelTurnedOff } from '#shared/turned-off-models.ts';
import { h, setChildren, setText } from './dom.ts';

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
  let modelList: ModelList = NO_MODELS;
  let selection: ModelSelection = { model, variant: normalizeVariant(variant) };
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
    isUnavailable: (candidate: ModelSelection): boolean => isSelectionUnavailable(candidate, modelList),
    getValue: (): ModelSelection => ({ ...selection }),
    setValue(nextSelection: ModelSelection): void {
      selection = { model: nextSelection.model, variant: normalizeVariant(nextSelection.variant) };
      render();
    },
  };

  function render(): void {
    const choices = describeChoices();
    setChildren(
      modelSelect,
      choices.models.map(buildOption),
      choices.modelGroups.map((group) => h('optgroup', { label: group.label }, group.options.map(buildOption))),
    );
    modelSelect.value = selection.model ?? '';
    renderEffortAndWarning(choices);
  }

  // A model the user picks leaves the list of models as it is, until the picker is drawn again.
  function renderEffortAndWarning(choices: ModelChoices): void {
    setChildren(effortSelect, choices.efforts.map(buildOption));
    effortSelect.value = selection.variant ?? '';
    effortSelect.disabled = choices.isEffortOff;
    setText(turnedOffWarning, choices.warning ?? '');
    turnedOffWarning.hidden = !choices.warning;
    if (choices.warning) modelSelect.setAttribute('aria-describedby', turnedOffWarning.id);
    else modelSelect.removeAttribute('aria-describedby');
  }

  // The choices for the selection, which loses an effort its listed model does not offer.
  function describeChoices(): ModelChoices {
    const choices = describeModelChoices(selection, modelList);
    selection = choices.selection;
    return choices;
  }

  function handleModelChange(): void {
    selection = chooseModel(selection, modelSelect.value || null, modelList);
    renderEffortAndWarning(describeChoices());
    onChange?.(selection);
  }

  function handleEffortChange(): void {
    selection = { model: selection.model, variant: effortSelect.value || null };
    onChange?.(selection);
  }
}

function buildOption(choice: ModelChoice): HTMLOptionElement {
  return h('option', { value: choice.value }, choice.label);
}
