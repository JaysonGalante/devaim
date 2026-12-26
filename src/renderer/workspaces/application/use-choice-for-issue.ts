import { type WritableComputedRef, computed, shallowRef } from 'vue';

// What the user picks for each issue, such as its type or its branch. An issue starts with its own default, and the choice
// is still there when the user comes back to the issue.
export function useChoiceForIssue<Value>(getIssueId: () => string | null, getDefault: () => Value): WritableComputedRef<Value> {
  const choices = shallowRef<ReadonlyMap<string | null, { readonly value: Value }>>(new Map());
  return computed({
    get: () => {
      const choice = choices.value.get(getIssueId());
      return choice ? choice.value : getDefault();
    },
    set: (value) => {
      choices.value = new Map(choices.value).set(getIssueId(), { value });
    },
  });
}
