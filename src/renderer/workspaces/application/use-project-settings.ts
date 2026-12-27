import { useQueryClient } from '@tanstack/vue-query';
import { type WritableComputedRef, computed, inject, shallowRef } from 'vue';
import type { ModelSelection } from '#renderer/agents/index.ts';
import { PROJECT_GATEWAY, updateProject } from '#renderer/projects/index.ts';
import type { Project, ProjectChanges } from '#shared/contract';
import type { LastFailure } from './use-last-failure.ts';

export interface ProjectSettings {
  readonly selection: WritableComputedRef<ModelSelection>;
  readonly isAutoMode: WritableComputedRef<boolean>;
}

export interface ProjectSettingsOptions {
  readonly attempt: LastFailure['attempt'];
  readonly onSaved: () => void;
}

// What the agent of a project runs with. Each is saved as soon as the user changes it, and goes back when it cannot be.
export function useProjectSettings(getProject: () => Project, { attempt, onSaved }: ProjectSettingsOptions): ProjectSettings {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), projects };

  async function save(changes: ProjectChanges): Promise<void> {
    if (await attempt(() => updateProject(data, getProject().id, changes))) onSaved();
  }

  return {
    selection: useSavedValue(
      () => ({ model: getProject().model, variant: getProject().variant }),
      ({ model, variant }) => save({ model, variant }),
    ),
    isAutoMode: useSavedValue(
      () => getProject().isAutoMode,
      (isAutoMode) => save({ isAutoMode }),
    ),
  };
}

// Shows what the user chose while it is saved, then what is saved. Only the last choice counts.
function useSavedValue<Value>(getSaved: () => Value, save: (value: Value) => Promise<void>): WritableComputedRef<Value> {
  const pending = shallowRef<{ readonly choice: Value } | null>(null);

  async function choose(choice: Value): Promise<void> {
    const last = { choice };
    pending.value = last;
    await save(choice);
    if (pending.value === last) pending.value = null;
  }

  return computed({
    get: () => (pending.value ? pending.value.choice : getSaved()),
    set: (choice) => {
      void choose(choice);
    },
  });
}
