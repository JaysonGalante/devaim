import { onScopeDispose, shallowRef, watch } from 'vue';
import { useSeenProjects } from './seen-projects.ts';

// Notes that the user sees the project that the window shows, while devaim is the app that they use. A project left open behind
// another app is not seen: its agent can finish there without the user.
export function useSeenProject(getShownId: () => string | null): void {
  const seenProjects = useSeenProjects();
  const isInFront = shallowRef(document.hasFocus());
  const listeners = {
    focus: () => (isInFront.value = true),
    blur: () => (isInFront.value = false),
    // devaim quits, or the window loads again.
    pagehide: () => {
      seenProjects.look(null);
    },
  };

  watch(
    () => (isInFront.value ? getShownId() : null),
    (projectId) => {
      seenProjects.look(projectId);
    },
    { immediate: true, flush: 'sync' },
  );
  for (const [event, listener] of Object.entries(listeners)) window.addEventListener(event, listener);
  onScopeDispose(() => {
    seenProjects.look(null);
    for (const [event, listener] of Object.entries(listeners)) window.removeEventListener(event, listener);
  });
}
