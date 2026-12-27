import { type Ref, computed, shallowRef, watch } from 'vue';
import { findGroup } from '../domain/live-status.ts';
import type { LiveStatuses } from './use-live-statuses.ts';

// How many projects need the user now. Until GitHub answers for the first time, or fails to, devaim does not know which ones are
// merged, and would count some of them: it gives 0 until then.
export function useAttentionCount({ statuses, github }: Pick<LiveStatuses, 'statuses' | 'github'>): Readonly<Ref<number>> {
  const hasGithubAnswered = shallowRef(false);
  watch(
    () => github.readAt.value > 0 || github.error.value !== null,
    (hasAnswered) => {
      hasGithubAnswered.value ||= hasAnswered;
    },
    { immediate: true, flush: 'sync' },
  );
  return computed(() => {
    if (!hasGithubAnswered.value) return 0;
    return (statuses.value ?? []).filter(({ status }) => findGroup(status) === 'attention').length;
  });
}
