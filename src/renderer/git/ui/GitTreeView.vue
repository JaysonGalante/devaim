<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue';
import { useGitTree } from '../application/use-git-tree.ts';
import { chooseAfterRemoval, listRemovableWorktrees } from '../domain/git-tree.ts';
import GitTree from './GitTree.vue';
import type { GitTreeHandle } from './handles.ts';

// The Git tree tab of a project, whose workspace mounts it the first time the tab shows, and keeps it until it closes.
const { projectId } = defineProps<{ projectId: string }>();

const { tree, isReading, readAt, error, failures, removingWorktrees, refresh, remove, openPullRequest } = useGitTree(projectId);
const screen = useTemplateRef<GitTreeHandle>('screen');

async function refreshTree(): Promise<void> {
  await refresh();
  await nextTick();
  showFailure();
}

// The focus was on the button of the branch, and falls to the page as the branch leaves the list. The button that takes
// its place gets it. A branch still listed keeps its own: another one would then be a key away from its removal.
async function removeBranch(worktreePath: string): Promise<void> {
  const listedBefore = listRemovableWorktrees(tree.value?.groups ?? []);
  await remove(worktreePath);
  await nextTick();
  const left = listRemovableWorktrees(tree.value?.groups ?? []);
  if (left.includes(worktreePath)) showFailure();
  else screen.value?.focusAfterRemoval(chooseAfterRemoval(worktreePath, { listedBefore, left }));
}

function showFailure(): void {
  if (error.value !== null) screen.value?.scrollToError();
}
</script>

<template>
  <GitTree
    ref="screen"
    :tree="tree"
    :is-reading="isReading"
    :read-at="readAt"
    :error="error"
    :failures="failures"
    :removing-worktrees="removingWorktrees"
    @refresh="refreshTree"
    @open-pull-request="openPullRequest"
    @remove="removeBranch"
  />
</template>
