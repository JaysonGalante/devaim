import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import { PROJECT_GATEWAY, updateProject, useProject } from '#renderer/projects/index.ts';
import type { ConnectorSummary } from '#shared/contract';
import { AGENT_GATEWAY } from './ports.ts';
import { projectConnectorsQuery } from './queries.ts';

export interface ProjectConnectors {
  // The connectors that the agent of the project can use, on or off as the user chose last. Undefined until read once.
  readonly connectors: Readonly<Ref<readonly ConnectorSummary[] | undefined>>;
  // Why the last read failed, null once one works, and how many failed so far.
  readonly readError: Readonly<Ref<unknown>>;
  readonly readFailures: Readonly<Ref<number>>;
  // Why the last change was not saved, until the user turns a switch again.
  readonly changeError: Readonly<Ref<unknown>>;
  readonly setEnabled: (connectorId: string, isEnabled: boolean) => void;
}

// The connectors of a project: they are read each time isShown() turns true, as the configs of OpenCode and of Claude Code
// change outside devaim. The project holds those that the user turned off, saved at once. A change starts from what shows,
// with a change still being saved. So a second switch turned before the first is saved keeps the first. onSaved runs once
// each change is saved.
export function useProjectConnectors(
  projectId: string,
  { isShown, onSaved }: { isShown: () => boolean; onSaved: () => void },
): ProjectConnectors {
  const agents = inject(AGENT_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  if (!agents || !projects) throw new Error('The agents and projects gateways are not provided: createRendererApp() provides them.');
  const queryClient = useQueryClient();
  const project = useProject(projectId);
  const { data, error, errorUpdateCount } = useQuery(
    computed(() => ({ ...projectConnectorsQuery(agents, projectId), enabled: isShown(), gcTime: 0 })),
  );
  const {
    mutate,
    variables,
    isPending,
    error: changeError,
  } = useMutation({
    mutationFn: (disabledConnectors: string[]) => updateProject({ queryClient, projects }, projectId, { disabledConnectors }),
    onSuccess: onSaved,
  });
  const disabledIds = computed(() => (isPending.value ? variables.value : project.value?.disabledConnectors) ?? []);

  return {
    connectors: computed(() => data.value?.map((connector) => ({ ...connector, enabled: !disabledIds.value.includes(connector.id) }))),
    readError: error,
    readFailures: errorUpdateCount,
    changeError,
    setEnabled: (connectorId, isEnabled) => {
      const otherIds = disabledIds.value.filter((id) => id !== connectorId);
      mutate(isEnabled ? otherIds : [...otherIds, connectorId]);
    },
  };
}
