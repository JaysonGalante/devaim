import { type WritableComputedRef, computed, shallowRef } from 'vue';

// What the user picks for one issue, such as its type or its branch. Another issue starts with its own default, and the
// choice is still there when the user comes back to the issue.
export function useChoiceForIssue<Value>(getIssueId: () => string | null, getDefault: () => Value): WritableComputedRef<Value> {
  const choice = shallowRef<{ readonly issueId: string | null; readonly value: Value } | null>(null);
  return computed({
    get: () => (choice.value && choice.value.issueId === getIssueId() ? choice.value.value : getDefault()),
    set: (value) => {
      choice.value = { issueId: getIssueId(), value };
    },
  });
}
