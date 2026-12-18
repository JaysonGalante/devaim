import { readModels, refreshModels } from '#renderer/agents/index.ts';
import type { ModelList } from '#shared/contract';
import { windowData } from './window-data.ts';

type ModelsListener = (modelList: ModelList) => void;

const EMPTY_MODEL_LIST: ModelList = {
  models: [],
  areModelsListed: false,
  disabledProviderIds: [],
  providerLabels: {},
  areFreeModelsEnabled: false,
};
const listeners = new Set<ModelsListener>();
let modelsPromise: Promise<ModelList> | null = null;
let latestRequest: Promise<ModelList> | null = null;

export function fetchModels({ refresh = false }: { refresh?: boolean } = {}): Promise<ModelList> {
  if (modelsPromise && !refresh) return modelsPromise;
  const request: Promise<ModelList> = (refresh ? refreshModels(windowData()) : readModels(windowData())).then(
    (modelList) => {
      if (!modelList.areModelsListed) forgetModels(request);
      return modelList;
    },
    (error: unknown) => {
      forgetModels(request);
      throw error;
    },
  );
  modelsPromise = request;
  latestRequest = request;
  if (refresh)
    request
      .then((modelList) => {
        if (latestRequest === request) listeners.forEach((listener) => listener(modelList));
      })
      .catch(() => {});
  return request;
}

export function onModelsChanged(listener: ModelsListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function forgetModels(request: Promise<ModelList>): void {
  if (modelsPromise === request) modelsPromise = null;
}

export function loadModelsInto(target: { setModelList(modelList: ModelList): void }): void {
  fetchModels()
    .then((modelList) => target.setModelList(modelList))
    .catch(() => target.setModelList(EMPTY_MODEL_LIST));
  onModelsChanged((modelList) => target.setModelList(modelList));
}
