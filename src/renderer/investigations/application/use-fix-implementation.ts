import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import { PROJECT_GATEWAY, updateProject, useProject } from '#renderer/projects/index.ts';
import { TERMINAL_GATEWAY } from '#renderer/terminals/index.ts';
import { buildFixMessage } from '../domain/fix-message.ts';
import type { InvestigationFix } from '../domain/investigation-status.ts';

export interface FixImplementation {
  // The id of the fix that the user chose last. Null until then.
  readonly chosenFixId: Readonly<Ref<string | null>>;
  readonly isSending: Readonly<Ref<boolean>>;
  // Why the last fix was not sent, or not kept as the chosen one, until the user sends one again.
  readonly failure: Readonly<Ref<{ readonly fixKey: string; readonly error: Error } | null>>;
  // Asks the agent of the project to implement the fix, then keeps it as the chosen one.
  readonly implement: (fix: InvestigationFix) => void;
}

export function useFixImplementation(projectId: string): FixImplementation {
  const terminals = inject(TERMINAL_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  if (!terminals || !projects) throw new Error('The terminals and projects gateways are not provided: createRendererApp() provides them.');
  const queryClient = useQueryClient();
  const project = useProject(projectId);
  const { mutate, variables, isPending, error } = useMutation({
    mutationFn: async (fix: InvestigationFix) => {
      await terminals.sendToAgent(projectId, buildFixMessage(fix), { kind: 'fix', subject: fix.title || null });
      await updateProject({ queryClient, projects }, projectId, { chosenFixId: fix.id });
    },
  });
  return {
    chosenFixId: computed(() => project.value?.chosenFixId ?? null),
    isSending: isPending,
    failure: computed(() => (error.value && variables.value ? { fixKey: variables.value.key, error: error.value } : null)),
    implement: (fix) => {
      mutate(fix);
    },
  };
}
