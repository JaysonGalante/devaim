import { useQueryClient } from '@tanstack/vue-query';
import { inject } from 'vue';
import { type DialogSave, PROJECT_GATEWAY, moveProject, useDialogSave } from '#renderer/projects/index.ts';
import type { MoveProjectDraft, MoveProjectResult } from '#shared/contract';

// Moves a project to another repository or branch. onMoved gets what the main process says of its old folder.
export function useMoveProject(
  projectId: string,
  { onMoved }: { onMoved: (result: MoveProjectResult) => void },
): DialogSave<MoveProjectDraft> {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), projects };
  return useDialogSave(({ repositoryId, branch }) => moveProject(data, projectId, { repositoryId, branch: branch.trim() }), onMoved);
}
