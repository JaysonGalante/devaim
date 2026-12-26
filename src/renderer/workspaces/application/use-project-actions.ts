import { useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, shallowRef } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { PROJECT_GATEWAY, deleteProject, updateProject } from '#renderer/projects/index.ts';
import type { Project } from '#shared/contract';
import type { LastFailure } from './use-last-failure.ts';

export interface ProjectActions {
  readonly openIssue: () => void;
  readonly openFolder: () => void;
  readonly isDeleting: Readonly<Ref<boolean>>;
  // Deletes the project once the user confirms, which the main process asks. Ignored while it runs.
  readonly remove: () => Promise<void>;
  readonly isSkippingSetup: Readonly<Ref<boolean>>;
  // Marks the project as ready, whatever its setup did, and tells whether it is saved.
  readonly skipSetup: () => Promise<boolean>;
}

export interface ProjectActionsOptions {
  readonly attempt: LastFailure['attempt'];
  readonly onDeleted: () => void;
}

export function useProjectActions(getProject: () => Project, { attempt, onDeleted }: ProjectActionsOptions): ProjectActions {
  const projects = inject(PROJECT_GATEWAY);
  const desktop = inject(DESKTOP_GATEWAY);
  if (!projects || !desktop) throw new Error('The projects and desktop gateways are not provided: createRendererApp() provides them.');
  const data = { queryClient: useQueryClient(), projects };
  const isDeleting = shallowRef(false);
  const isSkippingSetup = shallowRef(false);

  return {
    openIssue: () => {
      void attempt(() => desktop.openExternal(getProject().issue.url));
    },
    openFolder: () => {
      void attempt(() => projects.revealProject(getProject().id));
    },
    isDeleting,
    remove: async () => {
      if (isDeleting.value) return;
      isDeleting.value = true;
      await attempt(async () => {
        if (await deleteProject(data, getProject().id)) onDeleted();
      });
      isDeleting.value = false;
    },
    isSkippingSetup,
    skipSetup: async () => {
      isSkippingSetup.value = true;
      const isSaved = await attempt(() => updateProject(data, getProject().id, { status: 'ready' }));
      isSkippingSetup.value = false;
      return isSaved;
    },
  };
}
