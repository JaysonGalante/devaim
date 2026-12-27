import { defineStore } from 'pinia';
import { shallowRef } from 'vue';
import type { TranslatableText } from '#shared/i18n/text.ts';

// The last error that no screen shows, until the user dismisses it. count tells one from the next, even in the same words.
export const useUncaughtErrors = defineStore('uncaughtErrors', () => {
  const last = shallowRef<TranslatableText | null>(null);
  const count = shallowRef(0);
  return {
    last,
    count,
    report: (error: TranslatableText) => {
      last.value = error;
      count.value += 1;
    },
    dismiss: () => {
      last.value = null;
    },
  };
});
