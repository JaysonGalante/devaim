import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import type { ProjectTypeLabels } from '#shared/contract';
import type { FolderTree } from '#shared/folder-tree.ts';
import { type ProjectsAndFolders, buildProjectTree } from '../domain/project-tree.ts';
import { PROJECT_GATEWAY } from './ports.ts';
import { foldersQuery, projectsQuery } from './queries.ts';
import { useProjectTypes } from './use-project-types.ts';

export interface ProjectTree {
  readonly items: Readonly<Ref<ProjectsAndFolders>>;
  // The same, each folder over what it holds.
  readonly tree: Readonly<Ref<FolderTree>>;
  readonly projectTypes: Readonly<Ref<ProjectTypeLabels | undefined>>;
}

// The projects and their folders, live.
export function useProjectTree(): ProjectTree {
  const gateway = inject(PROJECT_GATEWAY);
  if (!gateway) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  // The reads start together, and none waits for another: useQuery() gives refs at once, not a promise to await.
  const { data: projects } = useQuery(projectsQuery(gateway));
  const { data: folders } = useQuery(foldersQuery(gateway));
  const items = computed(() => ({ projects: projects.value ?? [], folders: folders.value ?? [] }));
  return { items, tree: computed(() => buildProjectTree(items.value)), projectTypes: useProjectTypes() };
}
