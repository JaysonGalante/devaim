<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import type { MoveProjectResult, Project } from '#shared/contract';
import { useBranchChoice } from '../application/use-branch-choice.ts';
import { useMoveProject } from '../application/use-move-project.ts';
import { chooseDestinationId, toIssue } from '../domain/branch-choice.ts';
import MoveProjectDialog from './MoveProjectDialog.vue';

// The dialog that moves a project, while the screen draws it. moved reports the project at its new place, with what became
// of its old folder; close reports Cancel or Escape.
const { project } = defineProps<{ project: Project }>();
const emit = defineEmits<{ moved: [result: MoveProjectResult]; close: [] }>();

const issue = toIssue(project.issue);
const { repositoryOptions, repositoryId, repository, branch, branchProblem, suggestionError, isReady } = useBranchChoice({
  getIssue: () => issue,
  getType: () => project.type,
  chooseInitialId: (choices) => chooseDestinationId(project, choices),
});
const { isSaving, error, failures, save } = useMoveProject(project.id, {
  onMoved: (result) => {
    emit('moved', result);
  },
});
// Why the last move failed says nothing of another repository.
const triedRepositoryId = shallowRef<string | null>(null);
const moveError = computed(() => (triedRepositoryId.value === repositoryId.value ? error.value : null));

function move(): void {
  triedRepositoryId.value = repositoryId.value;
  void save({ repositoryId: repositoryId.value, branch: branch.value });
}
</script>

<template>
  <MoveProjectDialog
    v-if="repository"
    v-model:repository-id="repositoryId"
    v-model:branch="branch"
    :repository-options="repositoryOptions"
    :repository="repository"
    :branch-problem="branchProblem"
    :is-ready="isReady"
    :is-moving="isSaving"
    :error="suggestionError ?? moveError"
    :failures="failures"
    @move="move"
    @close="emit('close')"
  />
</template>
