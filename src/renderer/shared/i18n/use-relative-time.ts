import { type Ref, computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { type RelativeTimeStyle, formatRelativeTime } from './relative-time.ts';
import { useLanguage } from './use-language.ts';

const CLOCK_TICK_MS = 30 * 1000;

// How far a date is from now, in the window language, and as time goes by: "just now", then "1 minute ago". Null while
// there is no date.
export function useRelativeTime(isoDate: () => string | null, style?: RelativeTimeStyle): Readonly<Ref<Text | null>> {
  const language = useLanguage();
  const now = shallowRef(Date.now());
  const tick = () => {
    now.value = Date.now();
  };
  const clock = setInterval(tick, CLOCK_TICK_MS);
  onScopeDispose(() => {
    clearInterval(clock);
  });
  // A date newer than the last tick would otherwise be in the future.
  watch(isoDate, tick, { flush: 'sync' });
  return computed(() => {
    const date = isoDate();
    return date === null ? null : formatRelativeTime(date, language, now.value, style);
  });
}
