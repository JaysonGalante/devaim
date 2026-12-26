<script setup lang="ts">
import { useChanges } from '../application/use-changes.ts';
import ChangesPanel from './ChangesPanel.vue';

// The Changes tab of a project, whose workspace mounts it the first time the tab shows, and keeps it until it closes.
// isShown tells whether the user sees it: the changes are read again and again only then.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const { branches, worktreePath, changes, changesFailure, readAt, choice, diff, diffFailure, isWaiting, refresh } = useChanges(
  projectId,
  () => isShown,
);
const { view, commit, groups, file, place, chooseCommit, chooseFile } = choice;
</script>

<template>
  <ChangesPanel
    v-model:worktree-path="worktreePath"
    v-model:view="view"
    :branches="branches"
    :changes="changes"
    :changes-failure="changesFailure"
    :read-at="readAt"
    :commit="commit"
    :groups="groups"
    :file="file"
    :place="place"
    :diff="diff"
    :diff-failure="diffFailure"
    :is-waiting="isWaiting"
    @choose-commit="chooseCommit"
    @choose-file="chooseFile"
    @refresh="refresh"
  />
</template>
