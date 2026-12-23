import { useMutation } from '@tanstack/vue-query';
import { type Ref, inject } from 'vue';
import { PROJECT_GATEWAY } from './ports.ts';

export interface IssueRefresh {
  readonly isRefreshing: Readonly<Ref<boolean>>;
  // Why the last refresh failed, until the next one starts.
  readonly error: Readonly<Ref<unknown>>;
  readonly refresh: () => void;
}

// Has the main process read the issue of a project from its source again, and write it in the .devaim folder. onRefreshed
// reads what it wrote, before the refresh ends.
export function useIssueRefresh(projectId: string, { onRefreshed }: { onRefreshed: () => Promise<unknown> }): IssueRefresh {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const { isPending, error, mutate } = useMutation({
    mutationFn: () => projects.refreshIssue(projectId),
    onSuccess: () => onRefreshed(),
  });
  return {
    isRefreshing: isPending,
    error,
    refresh: () => {
      mutate();
    },
  };
}
