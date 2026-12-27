<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog, BaseHint, BasePill, BaseWarningText } from '#renderer/shared/ui/index.ts';
import { joinTexts, text } from '#shared/i18n/text.ts';
import type { CommentRequest } from '../domain/branch-stack.ts';
import { nameEntry } from '../domain/project-branches.ts';
import { describeMainState } from '../domain/pull-requests.ts';

// Before the comments on a branch go to the agent, when they change more than that branch of the project: which pull requests are
// outside the project, and the branches stacked on it, which the agent updates too, in that order.
const { request } = defineProps<{ request: CommentRequest }>();
const emit = defineEmits<{ send: [] }>();
const isOpen = defineModel<boolean>('open', { required: true });

const commentCount = computed(() => request.comments.length);
const params = computed(() => ({ branch: nameEntry(request.branch), count: commentCount.value }));

const lines = computed(() =>
  request.stacked.map(({ entry }) => ({ entry, state: entry.pullRequest && describeMainState(entry.pullRequest) })),
);
// The pull requests that the agent changes, and that are not part of the work of the user.
const warning = computed(() => {
  const outside = [request.branch, ...request.stacked.map(({ entry }) => entry)].filter(({ worktreePath }) => worktreePath === null);
  const [first] = outside;
  if (!first) return null;
  if (outside.length === 1) return text('projects.changes.outsideWarning', { branch: nameEntry(first) });
  return text('projects.changes.outsideWarningSeveral', { branches: joinTexts(outside.map(nameEntry), ', ') });
});
</script>

<template>
  <BaseDialog
    v-model:open="isOpen"
    :title="text(commentCount === 1 ? 'projects.changes.stackTitleOne' : 'projects.changes.stackTitle', params)"
  >
    <BaseWarningText v-if="warning" :message="warning" />
    <template v-if="lines.length > 0">
      <p class="stack-text">
        <AppText :text="text(commentCount === 1 ? 'projects.changes.stackIntroOne' : 'projects.changes.stackIntro', params)" />
      </p>
      <ol class="stacked-branches">
        <li v-for="{ entry, state } in lines" :key="entry.id" class="stacked-branch">
          <span class="stacked-names">
            <span v-if="entry.pullRequest"
              ><span class="muted">{{ `#${entry.pullRequest.number}` }}</span> {{ entry.pullRequest.title }}</span
            >
            <span v-else><AppText :text="text('feature.gitTree.noPullRequestYet')" /></span>{{ ' ' }}
            <span class="stacked-branch-name muted"
              ><span class="mono">{{ entry.label }}</span
              ><template v-if="entry.worktreePath === null"> · <AppText :text="text('projects.changes.outside')" /></template
            ></span> </span
          >{{ ' ' }}
          <BasePill v-if="state" :label="state.label" :tone="state.tone" />
        </li>
      </ol>
      <BaseHint :message="text('projects.changes.stackNote')" />
    </template>
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" @click="isOpen = false" />
      <BaseButton
        :label="lines.length > 0 ? text('projects.changes.stackSend', { count: lines.length + 1 }) : text('projects.changes.sendOutside')"
        variant="primary"
        @click="emit('send')"
      />
    </template>
  </BaseDialog>
</template>

<style scoped lang="scss">
.stack-text {
  margin: 0;
}

.stacked-branches {
  margin: 0;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  list-style: none;
}

.stacked-branch {
  display: flex;
  align-items: center;
  gap: var(--space-2-5);
  padding: var(--space-2) var(--space-3);
}

.stacked-branch + .stacked-branch {
  border-top: 1px solid var(--border);
}

.stacked-names {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--space-0-5);
  min-width: 0;
  overflow-wrap: anywhere;
}

.stacked-branch-name {
  font-size: var(--font-size-xs);
}
</style>
