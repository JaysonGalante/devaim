import { type WritableComputedRef, computed, inject, shallowRef } from 'vue';
import { RUN_HEADER_STORE } from './ports.ts';

// Whether the header of the Agent tab is on one line. Each project keeps the choice of the user, on this computer.
export function useMinimizedRun(projectId: string): WritableComputedRef<boolean> {
  const store = inject(RUN_HEADER_STORE);
  if (!store) throw new Error('The store of the run headers is not provided: createRendererApp() provides it.');
  const isMinimized = shallowRef(store.readIsMinimized(projectId));
  return computed({
    get: () => isMinimized.value,
    set: (isNow) => {
      isMinimized.value = isNow;
      store.writeIsMinimized(projectId, isNow);
    },
  });
}
