import { capitalize } from '#shared/capitalize.ts';
import type { ModelList } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { findTurnedOffSwitch, isModelTurnedOff } from '#shared/turned-off-models.ts';

// A model and its effort, as the default model, a project or a scheduled task holds them. A null model lets OpenCode
// pick its default model, and a null effort runs the model at its default effort.
export interface ModelSelection {
  readonly model: string | null;
  readonly variant: string | null;
}

// An entry of the model or effort list: the value it selects, and what the user reads.
export interface ModelChoice {
  readonly value: string;
  readonly label: Text | string;
}

// The models of one provider, under its name.
export interface ModelChoiceGroup {
  readonly label: Text | string;
  readonly options: readonly ModelChoice[];
}

// What a model picker shows for a selection, with the models the main process lists.
export interface ModelChoices {
  // The selection without an effort that its listed model does not offer, which the picker shows and gives.
  readonly selection: ModelSelection;
  // OpenCode's default model, then the selected model when OpenCode does not list it, before the listed models.
  readonly models: readonly ModelChoice[];
  readonly modelGroups: readonly ModelChoiceGroup[];
  // The model's default effort, then the selected effort when the model's efforts are not known, then its efforts.
  readonly efforts: readonly ModelChoice[];
  // No effort to pick: the model offers none, or OpenCode's default model is selected.
  readonly isEffortOff: boolean;
  // Why the selected model cannot run: turned off, or no longer listed by OpenCode.
  readonly warning: Text | null;
}

// The models a picker shows until the main process lists them, or when it cannot.
export const NO_MODELS: ModelList = {
  models: [],
  areModelsListed: false,
  disabledProviderIds: [],
  providerLabels: {},
  areFreeModelsEnabled: false,
};

// OpenCode names the default effort `default`: a selection holds null instead.
export function normalizeVariant(variant: string | null): string | null {
  return variant && variant !== 'default' ? variant : null;
}

export function describeModelChoices(selection: ModelSelection, modelList: ModelList): ModelChoices {
  const { model } = selection;
  const listedModel = findListedModel(model, modelList);
  const variants = listedModel?.variants ?? [];
  const requestedVariant = normalizeVariant(selection.variant);
  // An effort the listed model does not offer is dropped; while the model's efforts are not known, it is kept.
  const variant =
    modelList.areModelsListed && listedModel && requestedVariant && !variants.includes(requestedVariant) ? null : requestedVariant;
  const keepsUnlistedVariant = Boolean(variant && !variants.includes(variant));
  return {
    selection: { model, variant },
    models: [
      { value: '', label: text('shared.modelPicker.openCodeDefault') },
      ...(model && !listedModel ? [{ value: model, label: describeUnlistedModel(model, modelList) }] : []),
    ],
    modelGroups: [...Map.groupBy(modelList.models, (candidate) => candidate.providerId)].map(([providerId, providerModels]) => ({
      label: describeProvider(providerId),
      options: providerModels.map((candidate) => ({ value: candidate.id, label: candidate.name })),
    })),
    efforts: [
      { value: '', label: text('shared.modelPicker.defaultEffort') },
      ...(keepsUnlistedVariant && variant ? [{ value: variant, label: capitalize(variant) }] : []),
      ...variants.map((candidate) => ({ value: candidate, label: capitalize(candidate) })),
    ],
    isEffortOff: variants.length === 0 && !keepsUnlistedVariant,
    warning: describeModelWarning(model, modelList),
  };
}

// The selection in a few words, such as "Claude Opus 5.5 · High", for a control too small for the picker.
export function describeSelection(selection: ModelSelection, modelList: ModelList): Text {
  const { selection: shown, models, modelGroups } = describeModelChoices(selection, modelList);
  const choices = [...models, ...modelGroups.flatMap(({ options }) => options)];
  const model = choices.find(({ value }) => value === (shown.model ?? ''))?.label ?? '';
  return joinTexts(shown.variant ? [model, capitalize(shown.variant)] : [model], ' · ');
}

// The selection once the user picks a model: the effort stays only when the new model offers it.
export function chooseModel(selection: ModelSelection, model: string | null, modelList: ModelList): ModelSelection {
  const variants = modelList.models.find((candidate) => candidate.id === model)?.variants ?? [];
  const variant = normalizeVariant(selection.variant);
  return { model, variant: variant && variants.includes(variant) ? variant : null };
}

// Whether the selection cannot run: its model is turned off, or OpenCode lists neither the model nor its effort.
export function isSelectionUnavailable({ model, variant }: ModelSelection, modelList: ModelList): boolean {
  if (!model) return false;
  if (isModelTurnedOff(model, modelList)) return true;
  if (!modelList.areModelsListed) return false;
  const listedModel = findListedModel(model, modelList);
  if (!listedModel) return true;
  const normalizedVariant = normalizeVariant(variant);
  return Boolean(normalizedVariant && !listedModel.variants.includes(normalizedVariant));
}

// Why a model is turned off: its provider is, or it is one of OpenCode's free models while they are off.
export function describeTurnedOffModel(modelId: string, modelList: ModelList): Text | null {
  const turnedOffSwitch = findTurnedOffSwitch(modelId, modelList);
  if (!turnedOffSwitch) return null;
  if (turnedOffSwitch.kind === 'free-models') return text('shared.turnedOffModel.freeModelsOff', { model: modelId });
  const providerLabel = modelList.providerLabels[turnedOffSwitch.providerId];
  return text('shared.turnedOffModel.modelOff', {
    model: modelId,
    provider: providerLabel ?? turnedOffSwitch.providerId,
  });
}

// Why a model cannot run: it is turned off, or OpenCode no longer lists it. Null for OpenCode's default model, and
// until the models are listed.
export function describeModelWarning(model: string | null, modelList: ModelList): Text | null {
  if (!model) return null;
  const turnedOff = describeTurnedOffModel(model, modelList);
  if (turnedOff) return turnedOff;
  return modelList.areModelsListed && !findListedModel(model, modelList) ? text('shared.modelPicker.unavailable', { model }) : null;
}

function findListedModel(model: string | null, modelList: ModelList) {
  return model ? modelList.models.find((candidate) => candidate.id === model) : undefined;
}

function describeUnlistedModel(model: string, modelList: ModelList): Text {
  return isModelTurnedOff(model, modelList)
    ? text('shared.modelPicker.turnedOff', { model })
    : text('shared.modelPicker.notListed', { model });
}

function describeProvider(providerId: string): Text | string {
  if (providerId === 'claude-agent') return text('domain.providers.claudeAgent.label');
  if (providerId === 'anthropic') return 'Claude API';
  return providerId;
}
