import type { ModelList } from '#shared/contract';
import { findTurnedOffSwitch } from '#shared/turned-off-models.ts';
import { t } from './i18n.ts';

export function describeTurnedOffModel(modelId: string, modelList: ModelList): string | null {
  const turnedOffSwitch = findTurnedOffSwitch(modelId, modelList);
  if (!turnedOffSwitch) return null;
  if (turnedOffSwitch.kind === 'free-models')
    return t(
      '{model} is one of the OpenCode free models, which are turned off. Pick another model, or turn them on in Settings → Model providers.',
      { model: modelId },
    );
  const providerLabel = modelList.providerLabels[turnedOffSwitch.providerId] ?? turnedOffSwitch.providerId;
  return t('{model} is turned off. Pick another model, or turn {provider} back on in Settings.', {
    model: modelId,
    provider: t(providerLabel),
  });
}
