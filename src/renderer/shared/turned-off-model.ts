import type { ModelList } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { findTurnedOffSwitch } from '#shared/turned-off-models.ts';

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
