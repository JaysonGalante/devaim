import type { ModelList } from './contract/agents.ts';

export type TurnedOffSwitch = { kind: 'provider'; providerId: string } | { kind: 'free-models' };

export type ModelSwitches = Omit<ModelList, 'providerLabels'>;

const FREE_MODEL_PROVIDER_IDS = ['opencode', 'opencode-go'];

export function isModelTurnedOff(modelId: string, switches: ModelSwitches): boolean {
  return findTurnedOffSwitch(modelId, switches) !== null;
}

export function findTurnedOffSwitch(modelId: string, switches: ModelSwitches): TurnedOffSwitch | null {
  const providerId = findModelProviderId(modelId);
  if (switches.disabledProviderIds.includes(providerId)) return { kind: 'provider', providerId };
  return isHiddenFreeModel(modelId, switches) ? { kind: 'free-models' } : null;
}

export function canBeFreeModel(modelId: string): boolean {
  return FREE_MODEL_PROVIDER_IDS.includes(findModelProviderId(modelId));
}

export function findModelProviderId(modelId: string): string {
  const separatorIndex = modelId.indexOf('/');
  return separatorIndex === -1 ? modelId : modelId.slice(0, separatorIndex);
}

function isHiddenFreeModel(modelId: string, { models, areModelsListed, areFreeModelsEnabled }: ModelSwitches): boolean {
  if (areFreeModelsEnabled || !areModelsListed || !canBeFreeModel(modelId)) return false;
  return !models.some((model) => model.id === modelId);
}
