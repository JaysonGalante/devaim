import { type Ref, shallowRef, watch } from 'vue';
import { isSame } from '#renderer/shared/cache/index.ts';
import { describeError } from '#shared/errors.ts';
import type { ReadFailure } from '../domain/changes.ts';

// Follows why the reads of a query fail. readKey tells what is read: the reason goes away with it, unless the same read
// failed for what comes next. sayAgain() has the next failure said even when its reason is the last one.
export function useReadFailure(
  { error, isFetching }: { error: Readonly<Ref<unknown>>; isFetching: Readonly<Ref<boolean>> },
  readKey: Readonly<Ref<unknown>>,
): { failure: Readonly<Ref<ReadFailure>>; sayAgain: () => void } {
  const failure = shallowRef<ReadFailure>({ error: null, count: 0 });
  let isSaidAgain = false;

  function show(nextError: unknown): void {
    const isSameReason = isSame(describeReason(nextError), describeReason(failure.value.error));
    if (isSameReason && !(isSaidAgain && nextError !== null)) return;
    failure.value = { error: nextError, count: failure.value.count + (nextError === null ? 0 : 1) };
  }

  // Once the query follows the key: before that, it still has the reason of the one before.
  watch(
    readKey,
    () => {
      show(error.value);
    },
    { flush: 'post' },
  );
  // A read that never worked loses its error as it runs again: the reason stays until this one ends.
  watch([error, isFetching], () => {
    if (isFetching.value) return;
    show(error.value);
    isSaidAgain = false;
  });
  return {
    failure,
    sayAgain: () => {
      isSaidAgain = true;
    },
  };
}

function describeReason(error: unknown): unknown {
  return error === null ? null : describeError(error);
}
