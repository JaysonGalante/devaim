import { type Ref, onScopeDispose, shallowRef } from 'vue';

const CLOCK_TICK_MS = 30 * 1000;

export interface Clock {
  // The time, in milliseconds, each 30 seconds.
  readonly now: Readonly<Ref<number>>;
  // Reads the time at once: a date newer than the last tick would otherwise be in the future.
  readonly tick: () => void;
}

// The moment that a screen counts from, as time goes by, such as for "5 minutes ago".
export function useClock(): Clock {
  const now = shallowRef(Date.now());
  const tick = () => {
    now.value = Date.now();
  };
  const clock = setInterval(tick, CLOCK_TICK_MS);
  onScopeDispose(() => {
    clearInterval(clock);
  });
  return { now, tick };
}
