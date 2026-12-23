<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseLinkButton, BasePill } from '#renderer/shared/ui/index.ts';
import type { StackNode } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeBranchStates, findRemovableWorktree } from '../domain/git-tree.ts';

// A branch of the stack, with its pull request and its states, then the branches stacked on it, each drawn the same way.
// A branch whose worktree is gone can leave the list: its button waits while it does, and keeps the focus.
const { node, hasSeveralBranches, removingWorktrees } = defineProps<{
  node: StackNode;
  hasSeveralBranches: boolean;
  removingWorktrees: ReadonlySet<string>;
}>();
const emit = defineEmits<{ openPullRequest: [url: string]; remove: [worktreePath: string] }>();

const states = computed(() => describeBranchStates(node, { hasSeveralBranches }));
const removableWorktree = computed(() => findRemovableWorktree(node));
</script>

<template>
  <li>
    <div :class="['stack-node', { 'is-current': node.isCurrent }]">
      <span class="mono stack-branch">{{ node.branch }}</span>
      <BaseLinkButton
        v-if="node.pullRequest"
        :label="`#${node.pullRequest.number} ${node.pullRequest.title}`"
        @click="emit('openPullRequest', node.pullRequest.url)"
      />
      <span v-else class="muted"><AppText :text="text('feature.gitTree.noPullRequestYet')" /></span>
      <BasePill v-for="({ label, tone }, index) in states" :key="index" :label="label" :tone="tone === 'neutral' ? undefined : tone" />
      <BaseButton
        v-if="removableWorktree !== null"
        :label="text('feature.gitTree.removeGoneBranch')"
        :aria-label="text('feature.gitTree.removeGoneBranchLabel', { branch: node.branch })"
        :data-worktree="removableWorktree"
        :is-busy="removingWorktrees.has(removableWorktree)"
        variant="quiet"
        @click="emit('remove', removableWorktree)"
      />
    </div>
    <ul v-if="node.children.length > 0">
      <StackBranch
        v-for="child in node.children"
        :key="child.branch"
        :node="child"
        :has-several-branches="hasSeveralBranches"
        :removing-worktrees="removingWorktrees"
        @open-pull-request="emit('openPullRequest', $event)"
        @remove="emit('remove', $event)"
      />
    </ul>
  </li>
</template>
