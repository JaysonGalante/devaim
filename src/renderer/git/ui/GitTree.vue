<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseCard, BaseErrorMessage, BaseRefreshButton, BaseToolbar, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { GitTree } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { countBranches, describeDivergence, nameRepository, parseGraph } from '../domain/git-tree.ts';
import CommitLine from './CommitLine.vue';
import type { GitTreeHandle } from './handles.ts';
import StackBranch from './StackBranch.vue';

// The Git tree of a project: for each of its repositories, the stack of its branches and their commits. While it is read
// again, the tree stays, with the scroll and the focus of the user, and Refresh waits. Why the last read or change failed
// shows above the tree.
const { tree, isReading, readAt, error, failures, removingWorktrees } = defineProps<{
  tree: GitTree | undefined;
  isReading: boolean;
  readAt: number;
  error: unknown;
  failures: number;
  removingWorktrees: ReadonlySet<string>;
}>();
const emit = defineEmits<{ refresh: []; openPullRequest: [url: string]; remove: [worktreePath: string] }>();

const render = useText();
const refreshButton = useTemplateRef<ButtonHandle>('refresh');
const body = useTemplateRef<HTMLElement>('body');
const groups = computed(() =>
  (tree?.groups ?? []).map((group) => ({
    group,
    // The repositories are named only when there are several.
    repository: tree && tree.groups.length > 1 ? nameRepository(group) : undefined,
    lines: parseGraph(group.graph),
  })),
);
const hasSeveralBranches = computed(() => countBranches(tree?.groups ?? []) > 1);

function nameGraph(repository: string | undefined): string {
  return render(
    repository === undefined
      ? text('feature.gitTree.commitGraphLabel')
      : text('feature.gitTree.commitGraphRepoLabel', { repo: repository }),
  );
}

defineExpose({
  scrollToError: () => {
    body.value?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'nearest' });
  },
  focusAfterRemoval: (worktreePath) => {
    if (document.activeElement !== document.body) return;
    const buttons = [...(body.value?.querySelectorAll<HTMLElement>('[data-worktree]') ?? [])];
    const next = buttons.find((button) => button.dataset.worktree === worktreePath);
    if (next) next.focus();
    else refreshButton.value?.focus();
  },
} satisfies GitTreeHandle);
</script>

<template>
  <div class="git-tree-panel">
    <BaseToolbar :title="text('feature.gitTree.title')">
      <BaseRefreshButton ref="refresh" :read-at="readAt" :is-reading="isReading" @click="emit('refresh')" />
    </BaseToolbar>
    <div ref="body" class="panel-scroll" :aria-busy="isReading || undefined">
      <BaseErrorMessage :key="failures" :error="error" />
      <p v-if="!tree && error === null" class="muted"><AppText :text="text('feature.gitTree.loading')" /></p>
      <template v-for="{ group, repository, lines } in groups" :key="group.repositoryId">
        <BaseCard :title="text('feature.gitTree.stack')" :count="repository">
          <div class="stack-base mono">{{ group.baseBranch }}</div>
          <ul class="stack-tree">
            <StackBranch
              v-for="root in group.roots"
              :key="root.branch"
              :node="root"
              :has-several-branches="hasSeveralBranches"
              :removing-worktrees="removingWorktrees"
              @open-pull-request="emit('openPullRequest', $event)"
              @remove="emit('remove', $event)"
            />
          </ul>
        </BaseCard>
        <BaseCard :title="text('feature.gitTree.stackCommits')" :count="repository">
          <p class="muted"><AppText :text="describeDivergence(group)" /></p>
          <pre
            class="graph-view"
            tabindex="0"
            :aria-label="nameGraph(repository)"
          ><CommitLine v-for="(line, index) in lines" :key="index" :line="line" /><span v-if="lines.length === 0" class="muted"><AppText :text="text('feature.gitTree.noCommitYet')" /></span></pre>
        </BaseCard>
      </template>
    </div>
  </div>
</template>
