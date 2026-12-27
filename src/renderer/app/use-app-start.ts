import { useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, shallowRef } from 'vue';
import { AGENT_GATEWAY, prepareModels } from '#renderer/agents/index.ts';
import { PROJECT_GATEWAY, loadApp } from '#renderer/projects/index.ts';
import { useNavigation } from './navigation.ts';

export interface AppStart {
  // Whether the window knows its projects, and what to show first.
  readonly isReady: Readonly<Ref<boolean>>;
  // Why the last start that failed did so. failures counts them, so that a screen reader says each one.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  readonly isStarting: Readonly<Ref<boolean>>;
  readonly start: () => Promise<void>;
}

// Reads what the window needs before its first screen, once at first, then each time that the user tries again.
export function useAppStart(): AppStart {
  const projects = inject(PROJECT_GATEWAY);
  const agents = inject(AGENT_GATEWAY);
  if (!projects || !agents) throw new Error('The projects and agents gateways are not provided: createRendererApp() provides them.');
  const data = { queryClient: useQueryClient(), projects, agents };
  const navigation = useNavigation();
  const isReady = shallowRef(false);
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  const isStarting = shallowRef(false);

  async function start(): Promise<void> {
    isStarting.value = true;
    try {
      const state = await loadApp(data);
      prepareModels(data);
      await navigation.showFirst(state.projects);
      isReady.value = true;
    } catch (reason) {
      error.value = reason;
      failures.value += 1;
    } finally {
      isStarting.value = false;
    }
  }

  void start();
  return { isReady, error, failures, isStarting, start };
}
