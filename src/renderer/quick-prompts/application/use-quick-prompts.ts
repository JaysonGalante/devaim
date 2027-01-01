import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed } from 'vue';
import { injectQuickPrompts } from './ports.ts';
import { changeQuickPrompt, quickPromptList } from './queries.ts';

export function useQuickPrompts() {
  const quickPrompts = injectQuickPrompts();
  const queryClient = useQueryClient();
  const list = useQuery(quickPromptList(quickPrompts));
  return {
    prompts: computed(() => list.data.value ?? []),
    error: list.error,
    isPending: list.isPending,
    async create(originProjectId: string | null) {
      const view = await changeQuickPrompt({ queryClient, quickPrompts }, null, () => quickPrompts.createQuickPrompt(originProjectId));
      return view.prompt.id;
    },
  };
}
