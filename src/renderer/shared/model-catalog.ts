import type { ModelInfo } from '../../shared/contract/agents.ts';
import { devaim } from './api.ts';

type ModelsListener = (models: ModelInfo[]) => void;

const listeners = new Set<ModelsListener>();
let modelsPromise: Promise<ModelInfo[]> | null = null;

export function fetchModels({ refresh = false }: { refresh?: boolean } = {}): Promise<ModelInfo[]> {
  if (modelsPromise && !refresh) return modelsPromise;
  const request = devaim.listModels(refresh).catch((error: unknown) => {
    modelsPromise = null;
    throw error;
  });
  modelsPromise = request;
  if (refresh) request.then((models) => listeners.forEach((listener) => listener(models))).catch(() => {});
  return request;
}

export function onModelsChanged(listener: ModelsListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function loadModelsInto(picker: { setModels(models: ModelInfo[]): void }): void {
  fetchModels()
    .then((models) => picker.setModels(models))
    .catch(() => picker.setModels([]));
  onModelsChanged((models) => picker.setModels(models));
}
