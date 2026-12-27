<script setup lang="ts">
import { computed, useId } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog } from '#renderer/shared/ui/index.ts';
import { describeError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import type { DeletionProblem } from '../../domain/folder-deletion.ts';

// Tells why a folder is still there after its deletion, open while the screen draws it. All that it says describes it, so
// that a screen reader reads it as it opens. closed tells that it is gone, once it gave the focus back.
const { problem } = defineProps<{ problem: DeletionProblem }>();
const emit = defineEmits<{ close: []; closed: [] }>();

const id = useId();
const [errorId, summaryId, listId, stoppedId] = ['error', 'summary', 'list', 'stopped'].map((part) => `${id}-${part}`);
const describedBy = computed(() =>
  (problem.kind === 'failed' ? [errorId] : [summaryId, listId, stoppedId]).filter((part) => part !== undefined),
);
const title = computed(() => {
  if (problem.kind === 'failed') return text('projects.folders.folderNotDeleted');
  const count = problem.failures.length;
  return text(count === 1 ? 'projects.folders.projectNotDeleted' : 'projects.folders.projectsNotDeleted', { count });
});
</script>

<template>
  <BaseDialog :open="true" :title="title" size="narrow" :described-by="describedBy" @update:open="emit('close')" @closed="emit('closed')">
    <p v-if="problem.kind === 'failed'" :id="errorId"><AppText :text="describeError(problem.error)" /></p>
    <template v-else>
      <p :id="summaryId"><AppText :text="text('projects.folders.partialDeletion')" /></p>
      <ul :id="listId" class="deletion-failures">
        <li v-for="failure in problem.failures" :key="failure.projectId" class="deletion-failure">
          <strong>{{ failure.name }}</strong>
          <p v-if="failure.explanation"><AppText :text="failure.explanation" /></p>
          <p class="deletion-failure-error"><AppText :text="failure.error" /></p>
        </li>
      </ul>
      <p :id="stoppedId">
        <AppText :text="text(problem.failures.length === 1 ? 'projects.folders.stoppedProject' : 'projects.folders.stoppedProjects')" />
      </p>
    </template>
    <template #footer>
      <BaseButton :label="text('common.close')" variant="primary" size="regular" @click="emit('close')" />
    </template>
  </BaseDialog>
</template>
