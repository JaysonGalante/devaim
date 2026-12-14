import type { ModelList } from '#shared/contract';
import { findTurnedOffSwitch } from '#shared/turned-off-models.ts';
import { translateText } from './format.ts';
import { t } from './i18n.ts';

export function describeTurnedOffModel(modelId: string, modelList: ModelList): string | null {
  const turnedOffSwitch = findTurnedOffSwitch(modelId, modelList);
  if (!turnedOffSwitch) return null;
  if (turnedOffSwitch.kind === 'free-models') return t('shared.turnedOffModel.freeModelsOff', { model: modelId });
  const providerLabel = modelList.providerLabels[turnedOffSwitch.providerId];
  return t('shared.turnedOffModel.modelOff', {
    model: modelId,
    provider: providerLabel ? translateText(providerLabel) : turnedOffSwitch.providerId,
  });
}
