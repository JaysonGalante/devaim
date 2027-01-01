import { defineStore } from 'pinia';
import { computed, inject, shallowReactive } from 'vue';
import { PROMPT_DRAFT_STORE } from './ports.ts';
import { useQuickPrompts } from './use-quick-prompts.ts';

// Follow-ups keep their text too, but only a new question needs a shortcut of its own.
export const usePromptDrafts = defineStore('promptDrafts', () => {
  const store = inject(PROMPT_DRAFT_STORE);
  if (!store) throw new Error('The quick prompt draft store is not provided.');
  const { prompts } = useQuickPrompts();
  const messages = shallowReactive(store.readAll());
  const saved = computed(() => new Set(prompts.value.map(({ id }) => id)));
  const ids = computed(() => [...messages.keys()].filter((id) => !saved.value.has(id)));
  const entries = computed(() => ids.value.map((id) => ({ id, preview: read(id).trim().slice(0, 60) })));

  function read(id: string): string {
    return messages.get(id)?.message ?? '';
  }

  function update(id: string, message: string, submissionId?: string): void {
    if (!message.trim()) {
      forget(id);
      return;
    }
    const draft = { message, submissionId };
    messages.set(id, draft);
    store?.write(id, draft);
  }

  function isSubmitted(id: string, submissionId: string): boolean {
    return messages.get(id)?.submissionId === submissionId;
  }

  function forget(id: string): void {
    messages.delete(id);
    store?.forget(id);
  }

  return { ids, entries, read, update, isSubmitted, forget };
});
