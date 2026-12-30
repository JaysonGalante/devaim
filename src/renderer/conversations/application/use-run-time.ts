import { type Ref, computed, shallowRef, watch } from 'vue';
import type { AgentRun } from '#shared/contract';

const TICK_MS = 1000;

// How long the work of the agent has lasted, in milliseconds. It goes up each second while the agent works and the user sees it. Null
// when it has not worked.
export function useRunTime(getRun: () => AgentRun | null, isShown: () => boolean): Readonly<Ref<number | null>> {
  const now = shallowRef(Date.now());
  watch(
    () => isShown() && getRun()?.endedAt === null,
    (isTicking, _, onCleanup) => {
      if (!isTicking) return;
      const tick = () => {
        now.value = Date.now();
      };
      tick();
      const clock = setInterval(tick, TICK_MS);
      onCleanup(() => {
        clearInterval(clock);
      });
    },
    { immediate: true },
  );
  return computed(() => {
    const run = getRun();
    if (!run) return null;
    const end = run.endedAt === null ? now.value : Date.parse(run.endedAt);
    return Math.max(0, end - Date.parse(run.startedAt));
  });
}
