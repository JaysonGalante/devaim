<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseErrorMessage, BaseRefreshButton, BaseSelect, BaseToolbar } from '#renderer/shared/ui/index.ts';
import type { ChangedFile } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type BranchOption, type ReadFailure, describeFileCount } from '../domain/changes.ts';
import ChangedFileList from './ChangedFileList.vue';
import FileDiff from './FileDiff.vue';

// The files changed and not committed yet in the worktree of a branch, and the diff of the one chosen. The branches show
// only when there is a choice. When a read fails, what was last read stays, with the reason above it.
const { branches, files, filesFailure, readAt, chosenFile, diff, diffFailure, isWaiting } = defineProps<{
  branches: readonly BranchOption[];
  files: readonly ChangedFile[] | undefined;
  filesFailure: ReadFailure;
  readAt: number;
  chosenFile: ChangedFile | undefined;
  diff: string | undefined;
  diffFailure: ReadFailure;
  isWaiting: boolean;
}>();
const emit = defineEmits<{ choose: [file: ChangedFile]; refresh: [] }>();
const worktreePath = defineModel<string>('worktreePath', { required: true });
</script>

<template>
  <div class="changes-panel">
    <BaseToolbar :title="text('projects.changes.title')">
      <BaseSelect
        v-if="branches.length > 1"
        v-model="worktreePath"
        :options="branches"
        :label="text('projects.changes.branchLabel')"
        is-narrow
      />
      <span class="muted"><AppText v-if="files" :text="describeFileCount(files.length)" /></span>
      <BaseRefreshButton :read-at="readAt" :is-reading="isWaiting" @click="emit('refresh')" />
    </BaseToolbar>
    <BaseErrorMessage :key="filesFailure.count" :error="filesFailure.error" />
    <div class="changes-body" :aria-busy="isWaiting || undefined">
      <ChangedFileList :files="files ?? []" :chosen-file="chosenFile" @choose="emit('choose', $event)" />
      <FileDiff :key="chosenFile?.path" :path="chosenFile?.path" :diff="diff" :failure="diffFailure" :is-clean="files?.length === 0" />
    </div>
  </div>
</template>
