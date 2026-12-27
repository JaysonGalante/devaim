import { defineStore } from 'pinia';
import { inject, shallowRef } from 'vue';
import { useProjectIds } from '#renderer/projects/index.ts';
import { SEEN_PROJECT_STORE } from './ports.ts';

// The projects that the user has seen, and when. The one on screen is seen all along.
export const useSeenProjects = defineStore('seenProjects', () => {
  const store = inject(SEEN_PROJECT_STORE);
  if (!store) throw new Error('The store of the seen projects is not provided: createRendererApp() provides it.');
  const projectIds = useProjectIds();
  const start = store.readStart();
  const onScreen = shallowRef<string | null>(null);
  const times = shallowRef<ReadonlyMap<string, number>>(new Map());

  // The user leaves a project as they delete it: what this computer kept of it is gone, and must not come back.
  function note(projectId: string): void {
    if (!projectIds.value.includes(projectId)) return;
    const now = Date.now();
    times.value = new Map(times.value).set(projectId, now);
    store?.write(projectId, now);
  }

  return {
    // The user looks at this project now, and no longer at the one before. Null when they look at none.
    look: (projectId: string | null) => {
      if (onScreen.value !== null) note(onScreen.value);
      onScreen.value = projectId;
      if (projectId !== null) note(projectId);
    },
    // Whether the user has seen a project since this date.
    hasSeenSince: (projectId: string, date: string) => {
      const seenAt = times.value.get(projectId) ?? store.read(projectId) ?? 0;
      return onScreen.value === projectId || Date.parse(date) <= Math.max(seenAt, start);
    },
  };
});
