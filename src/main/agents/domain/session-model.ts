import type { ModelInfo } from '#shared/contract';
import { convertLegacyModelId } from './legacy-model-ids.ts';
import { isVariantOffered } from './model-catalog.ts';

const DEFAULT_VARIANT = 'default';

export interface SessionModel {
  providerID: string;
  id: string;
  variant?: string;
}

export function buildSessionModel(project: { model: string | null; variant: string | null }, models: ModelInfo[]): SessionModel | null {
  return buildResumedSessionModel(null, project, models);
}

export function buildResumedSessionModel(
  current: SessionModel | null,
  project: { model: string | null; variant: string | null },
  models: ModelInfo[],
): SessionModel | null {
  const wanted = project.model
    ? parseModelReference(project.model, project.variant)
    : current && parseModelReference(convertLegacyModelId(`${current.providerID}/${current.id}`), current.variant ?? null);
  if (!wanted) return null;
  const { variant, ...model } = wanted;
  const target = variant && isVariantOffered(models, `${model.providerID}/${model.id}`, variant) ? wanted : model;
  return current && isSameSessionModel(current, target) ? null : target;
}

function parseModelReference(modelId: string, variant: string | null): SessionModel {
  const separatorIndex = modelId.indexOf('/');
  return {
    providerID: modelId.slice(0, separatorIndex),
    id: modelId.slice(separatorIndex + 1),
    ...(variant && variant !== DEFAULT_VARIANT && { variant }),
  };
}

export function isSameSessionModel(first: SessionModel, second: SessionModel): boolean {
  return (
    first.providerID === second.providerID &&
    first.id === second.id &&
    (first.variant ?? DEFAULT_VARIANT) === (second.variant ?? DEFAULT_VARIANT)
  );
}
