import { type Ref, onScopeDispose, shallowRef, watch } from 'vue';

// How long the arrow of BaseRefreshButton takes to turn once: --duration-turn in tokens.scss.
export const TURN_MS = 800;

// Whether the arrow turns: while isReading() holds, and until it made one turn. Most reads of this computer take a few
// milliseconds: the arrow would flash, and the user would not see that the button worked.
export function useWholeTurn(isReading: () => boolean): Readonly<Ref<boolean>> {
  const isTurning = shallowRef(false);
  let startedAt = 0;
  let end: ReturnType<typeof setTimeout> | undefined;

  function start(): void {
    clearTimeout(end);
    startedAt = Date.now();
    isTurning.value = true;
  }

  function stop(): void {
    // Never more than a turn, even when the clock of the computer went back during the read.
    const leftMs = Math.min(TURN_MS, startedAt + TURN_MS - Date.now());
    if (leftMs <= 0) isTurning.value = false;
    else
      end = setTimeout(() => {
        isTurning.value = false;
      }, leftMs);
  }

  watch(
    isReading,
    (isReadingNow) => {
      if (isReadingNow) start();
      else stop();
    },
    { immediate: true },
  );
  onScopeDispose(() => {
    clearTimeout(end);
  });
  return isTurning;
}
