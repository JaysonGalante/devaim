import { type Ref, computed, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { type RelativeTimeStyle, formatRelativeTime } from './relative-time.ts';
import { useClock } from './use-clock.ts';
import { useLanguage } from './use-language.ts';

// How far a date is from now, in the window language, and as time goes by: "just now", then "1 minute ago". Null while
// there is no date.
export function useRelativeTime(isoDate: () => string | null, style?: RelativeTimeStyle): Readonly<Ref<Text | null>> {
  const language = useLanguage();
  const { now, tick } = useClock();
  watch(isoDate, tick, { flush: 'sync' });
  return computed(() => {
    const date = isoDate();
    return date === null ? null : formatRelativeTime(date, language, now.value, style);
  });
}
