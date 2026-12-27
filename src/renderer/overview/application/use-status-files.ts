import { type Ref, computed, inject } from 'vue';
import { PROJECT_GATEWAY, devaimFileQuery } from '#renderer/projects/index.ts';
import { type StatusFile, parseStatusFile } from '#shared/status-file.ts';
import { useReads } from './use-reads.ts';

export interface StatusFiles {
  // What the agent of each project wrote last in full, by the id of the project. Null when it wrote nothing.
  readonly files: Readonly<Ref<ReadonlyMap<string, StatusFile | null>>>;
  // Whether one was never read yet, nor failed to be.
  readonly isPending: () => boolean;
}

// The status file that the agents of several projects keep, such as that of their investigation. The last status stays while an agent
// writes a new one, as on its dashboard.
export function useStatusFiles(listProjectIds: () => readonly string[], fileName: string): StatusFiles {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const reads = useReads(listProjectIds, (projectId) => devaimFileQuery(projects, projectId, fileName));
  const files = computed<ReadonlyMap<string, StatusFile | null>>((last) => {
    const parse = (projectId: string, content: string) => parseStatusFile(content) ?? last?.get(projectId) ?? null;
    return new Map([...reads.byKey()].map(([projectId, { data }]) => [projectId, data ? parse(projectId, data) : null]));
  });
  return { files, isPending: () => reads.list().some(({ isPending }) => isPending) };
}
