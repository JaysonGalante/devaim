<script setup lang="ts">
import { useChanges } from '../application/use-changes.ts';
import UncommittedChanges from './UncommittedChanges.vue';

// The Changes tab of a project, whose workspace mounts it the first time the tab shows, and keeps it until it closes.
// isShown tells whether the user sees it: the files are read again and again only then.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const { branches, worktreePath, files, filesFailure, readAt, chosenFile, chooseFile, diff, diffFailure, isWaiting, refresh } = useChanges(
  projectId,
  () => isShown,
);
</script>

<template>
  <UncommittedChanges
    v-model:worktree-path="worktreePath"
    :branches="branches"
    :files="files"
    :files-failure="filesFailure"
    :read-at="readAt"
    :chosen-file="chosenFile"
    :diff="diff"
    :diff-failure="diffFailure"
    :is-waiting="isWaiting"
    @choose="chooseFile"
    @refresh="refresh"
  />
</template>
