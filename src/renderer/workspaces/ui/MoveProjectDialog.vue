<script setup lang="ts">
import { useTemplateRef } from 'vue';
import {
  BaseButton,
  BaseDialog,
  BaseErrorMessage,
  BaseField,
  BaseSelect,
  BaseTextInput,
  type ButtonHandle,
  type SelectOption,
} from '#renderer/shared/ui/index.ts';
import type { Repository } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// The dialog that moves a project to another repository or branch, open while the screen draws it, and why the last move
// failed under its fields. While the project moves, which can take the time of its setup command, the dialog stays open.
// move and close report its buttons; close also reports Escape.
defineProps<{
  repositoryOptions: readonly SelectOption<string>[];
  // The repository chosen, whose base branch and folder the hint tells.
  repository: Repository;
  branchProblem: Text | null;
  isReady: boolean;
  isMoving: boolean;
  error: unknown;
  failures: number;
}>();
const emit = defineEmits<{ move: []; close: [] }>();
const repositoryId = defineModel<string>('repositoryId', { required: true });
const branch = defineModel<string>('branch', { required: true });

const submitButton = useTemplateRef<ButtonHandle>('submitButton');

// The fields are unavailable while the project moves: the button takes the focus from the one that had it.
function submit(): void {
  submitButton.value?.focus();
  emit('move');
}
</script>

<template>
  <BaseDialog
    :open="true"
    :title="text('projects.moveProject.title')"
    is-form
    :is-busy="isMoving"
    @update:open="emit('close')"
    @submit="submit"
  >
    <BaseField :label="text('common.repository')">
      <BaseSelect v-model="repositoryId" :options="repositoryOptions" :disabled="isMoving" />
    </BaseField>
    <BaseField
      :label="text('projects.newProject.branch')"
      :hint="text('projects.newProject.branchHint', { base: repository.baseBranch, folder: repository.worktreeDir })"
      :error="branchProblem"
      is-error-polite
    >
      <BaseTextInput v-model="branch" class="mono" autocomplete="off" spellcheck="false" :disabled="isMoving" />
    </BaseField>
    <BaseErrorMessage :error="error" :announcement="failures" />
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" :is-busy="isMoving" @click="emit('close')" />
      <BaseButton
        ref="submitButton"
        :label="text(isMoving ? 'projects.moveProject.moving' : 'projects.moveProject.submit')"
        variant="primary"
        size="regular"
        type="submit"
        :disabled="!isReady"
        :is-busy="isMoving"
      />
    </template>
  </BaseDialog>
</template>
