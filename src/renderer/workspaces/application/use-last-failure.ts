import { type Ref, shallowRef } from 'vue';

export interface LastFailure {
  // Why the last action failed, until an action works or the user dismisses it.
  readonly error: Readonly<Ref<unknown>>;
  // Counts the failures, so that a screen reader says each one, even in the same words.
  readonly failures: Readonly<Ref<number>>;
  readonly dismiss: () => void;
  // Runs an action, and tells whether it worked.
  readonly attempt: (action: () => Promise<unknown>) => Promise<boolean>;
}

// One place that says why what the user asked did not happen, for a screen with several actions.
export function useLastFailure(): LastFailure {
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  return {
    error,
    failures,
    dismiss: () => {
      error.value = null;
    },
    attempt: async (action) => {
      try {
        await action();
        error.value = null;
        return true;
      } catch (reason) {
        error.value = reason;
        failures.value += 1;
        return false;
      }
    },
  };
}
