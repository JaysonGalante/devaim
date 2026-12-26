import { type Ref, shallowRef } from 'vue';

export interface DialogSave<Value> {
  readonly isSaving: Readonly<Ref<boolean>>;
  // Why the last save failed, until the next one starts. failures counts them, so that a screen reader says each one, even
  // in the same words.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // Ignored while another save runs.
  readonly save: (value: Value) => Promise<void>;
}

// The save of a dialog that stays open until it ends: onSaved gets what the change gives, and closes the dialog.
export function useDialogSave<Value, Result>(
  change: (value: Value) => Promise<Result>,
  onSaved: (result: Result) => void,
): DialogSave<Value> {
  const isSaving = shallowRef(false);
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  return {
    isSaving,
    error,
    failures,
    save: async (value) => {
      if (isSaving.value) return;
      isSaving.value = true;
      error.value = null;
      try {
        onSaved(await change(value));
      } catch (failure) {
        error.value = failure;
        failures.value += 1;
      } finally {
        isSaving.value = false;
      }
    },
  };
}
