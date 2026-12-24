import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import type { Project } from '#shared/contract';
import { PROJECT_GATEWAY } from './ports.ts';
import { projectsQuery } from './queries.ts';

// A project, as the window knows it now. Undefined once it is deleted.
export function useProject(projectId: string): Readonly<Ref<Project | undefined>> {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const { data } = useQuery(projectsQuery(projects));
  return computed(() => data.value?.find((candidate) => candidate.id === projectId));
}
