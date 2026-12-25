import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { type StatusFile, parseStatusFile } from '#shared/status-file.ts';
import { PROJECT_GATEWAY } from './ports.ts';
import { devaimFileQuery } from './queries.ts';

export interface AgentStatus<Status> {
  // The last status that the agent wrote in full. Null when there is none, undefined until its file was read once.
  readonly status: Readonly<Ref<Status | null | undefined>>;
  // Whether the file holds no status now, as while the agent writes it.
  readonly isBeingWritten: Readonly<Ref<boolean>>;
  // Why the last read failed, null once one works, and how many failed so far.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
}

// The status that the agent of a project keeps in a file of its .devaim folder, such as that of an investigation. It is
// read each time its tab shows, and follows what the agent writes from then on.
export function useAgentStatus<Status>(
  projectId: string,
  fileName: string,
  { toStatus, isShown }: { toStatus: (file: StatusFile) => Status; isShown: () => boolean },
): AgentStatus<Status> {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const {
    data: content,
    error,
    errorUpdateCount,
  } = useQuery(computed(() => ({ ...devaimFileQuery(projects, projectId, fileName), enabled: isShown(), gcTime: 0 })));
  const status = shallowRef<Status | null | undefined>();
  const isBeingWritten = shallowRef(false);

  watch(
    content,
    (written) => {
      if (written === undefined) return;
      const file = written === null ? null : parseStatusFile(written);
      isBeingWritten.value = written !== null && file === null;
      if (isBeingWritten.value) status.value ??= null;
      else status.value = file && toStatus(file);
    },
    { immediate: true },
  );

  return { status, isBeingWritten, error, failures: errorUpdateCount };
}
