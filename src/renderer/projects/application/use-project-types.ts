import { useQuery } from '@tanstack/vue-query';
import { type Ref, inject } from 'vue';
import type { ProjectTypeLabels } from '#shared/contract';
import { PROJECT_GATEWAY } from './ports.ts';
import { projectTypesQuery } from './queries.ts';

// The names of the project types, which the window reads as it starts.
export function useProjectTypes(): Readonly<Ref<ProjectTypeLabels | undefined>> {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  // The labels of the project types hold every message key: TypeScript gives up on useQuery() of their query options
  // (TS2590), not on the same options written out.
  const { queryKey } = projectTypesQuery(projects);
  return useQuery({ queryKey, queryFn: () => projects.fetchProjectTypes() }).data;
}
