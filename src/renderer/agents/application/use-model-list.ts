import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import type { ModelList } from '#shared/contract';
import { NO_MODELS } from '../domain/model-choices.ts';
import { AGENT_GATEWAY } from './ports.ts';
import { modelsQuery } from './queries.ts';

// The models the main process lists, live, for a screen that picks one or checks one: none until it lists them, or
// when it cannot, and then no model counts as missing.
export function useModelList(): Readonly<Ref<ModelList>> {
  const agents = inject(AGENT_GATEWAY);
  if (!agents) throw new Error('The agents gateway is not provided: createRendererApp() provides it.');
  const { data: models } = useQuery(modelsQuery(agents));
  return computed(() => models.value ?? NO_MODELS);
}
