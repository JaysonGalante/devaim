<script setup lang="ts">
import { computed } from 'vue';
import {
  BaseErrorMessage,
  BaseInlineField,
  BaseRefreshButton,
  BaseSegmentedControl,
  BaseSelect,
  BaseToolbar,
  BaseWarningText,
} from '#renderer/shared/ui/index.ts';
import type { BranchChanges, BranchCommit, ChangedFile } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import type { BranchOption, ReadFailure } from '../domain/changes.ts';
import {
  CHANGES_VIEWS,
  type ChangesViewId,
  type FileChoice,
  type FileGroup,
  describeMissingBase,
  describeNoDiff,
} from '../domain/changes-views.ts';
import type { FileComment } from '../domain/commented-files.ts';
import type { CommentAction } from '../domain/review-comments.ts';
import ChangedFileList from './ChangedFileList.vue';
import CommitList from './CommitList.vue';
import FileDiff from './FileDiff.vue';

// What changed in the worktree of a branch, in the view chosen, and the diff of the file chosen. The branches show only
// when there is a choice. When a read fails, what was last read stays, with the reason above it.
const {
  branches,
  changes,
  changesFailure,
  readAt,
  commit,
  groups,
  file,
  place,
  diff,
  diffFailure,
  comments,
  canComment,
  fileCommentCounts,
  commitCommentCounts,
  isWaiting,
  isReading,
} = defineProps<{
  branches: readonly BranchOption[];
  changes: BranchChanges | undefined;
  changesFailure: ReadFailure;
  // The time beside Refresh: when GitHub was last read, as the files are read again every few seconds.
  readAt: number;
  commit: BranchCommit | undefined;
  groups: readonly FileGroup[];
  file: FileChoice | undefined;
  // Another number for each branch, view, commit and file that the user goes to: its diff starts at the top.
  place: number;
  diff: string | undefined;
  diffFailure: ReadFailure;
  // The comments that the diff can show, and how many the user wrote in each file and in each commit.
  comments: readonly FileComment[];
  canComment: boolean;
  fileCommentCounts: ReadonlyMap<ChangedFile, number>;
  commitCommentCounts: ReadonlyMap<string, number>;
  // Whether the user waits for the files, and whether they wait for any read.
  isWaiting: boolean;
  isReading: boolean;
}>();
const emit = defineEmits<{
  chooseCommit: [commit: BranchCommit];
  chooseFile: [file: FileChoice];
  comment: [action: CommentAction];
  refresh: [];
}>();
// The bar above the views, for what the user does with the whole branch.
defineSlots<{ default?(): unknown }>();
const worktreePath = defineModel<string>('worktreePath', { required: true });
const view = defineModel<ChangesViewId | null>('view', { required: true });

const missingBase = computed(() => (changes && view.value ? describeMissingBase(view.value, changes) : null));
const noDiffMessage = computed(() => (changes && view.value ? describeNoDiff(view.value, changes, commit) : null));
</script>

<template>
  <div class="changes-panel">
    <BaseToolbar v-if="branches.length > 1">
      <template #title>
        <BaseInlineField :label="text('projects.changes.branchLabel')">
          <BaseSelect v-model="worktreePath" :options="branches" is-narrow />
        </BaseInlineField>
      </template>
    </BaseToolbar>
    <slot />
    <BaseToolbar class="views-toolbar">
      <template #title>
        <BaseSegmentedControl v-model="view" :label="text('projects.changes.viewsLabel')" :options="CHANGES_VIEWS" />
      </template>
      <BaseRefreshButton :read-at="readAt" :is-reading="isReading" @click="emit('refresh')" />
    </BaseToolbar>
    <BaseErrorMessage :key="changesFailure.count" :error="changesFailure.error" />
    <BaseWarningText v-if="missingBase" class="missing-base" :message="missingBase" />
    <div class="changes-body" :aria-busy="isWaiting || undefined">
      <div class="changes-lists">
        <CommitList
          v-if="view === 'commits' && changes?.committed && changes.committed.commits.length > 0"
          class="commits"
          :commits="changes.committed.commits"
          :comment-counts="commitCommentCounts"
          :chosen="commit"
          :has-older-commits="changes.committed.hasOlderCommits"
          @choose="emit('chooseCommit', $event)"
        />
        <ChangedFileList
          class="files"
          :groups="groups"
          :comment-counts="fileCommentCounts"
          :chosen="file"
          @choose="emit('chooseFile', $event)"
        />
      </div>
      <FileDiff
        :key="place"
        :path="file?.file.path"
        :commit="file?.scope.kind === 'commit' ? commit?.shortHash : undefined"
        :diff="diff"
        :failure="diffFailure"
        :message="noDiffMessage"
        :comments="comments"
        :can-comment="canComment"
        @comment="emit('comment', $event)"
      />
    </div>
  </div>
</template>

<style scoped lang="scss">
// In a narrow window, the refresh button goes below the views.
.views-toolbar {
  flex-wrap: wrap;
}

.missing-base {
  margin: var(--space-2) var(--space-3);
}

.changes-body {
  display: grid;
  flex: 1;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: minmax(200px, 0.4fr) minmax(0, 1fr);
  min-height: 0;
}

.changes-lists {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--border);
}

// The commits and the files each scroll on their own, so the files stay in view under a long list of commits.
.commits {
  flex: 0 1 auto;
  max-height: 50%;
}

.files {
  flex: 1;
  min-height: 0;
}
</style>
