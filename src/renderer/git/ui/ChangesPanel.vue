<script setup lang="ts">
import { computed, nextTick, useTemplateRef } from 'vue';
import { BaseErrorMessage, BaseRefreshButton, BaseSegmentedControl, BaseToolbar, BaseWarningText } from '#renderer/shared/ui/index.ts';
import type { BranchChanges, BranchCommit, ChangedFile, CodeViewerTheme, DiffOfFile } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import type { FileLayout } from '../domain/changed-file-tree.ts';
import type { ReadFailure } from '../domain/changes.ts';
import {
  CHANGES_VIEWS,
  type ChangesViewId,
  type FileChoice,
  type FileGroup,
  describeMissingBase,
  describeNoDiff,
} from '../domain/changes-views.ts';
import type { FileComment } from '../domain/commented-files.ts';
import { findFileStep } from '../domain/file-stepper.ts';
import type { CommentAction } from '../domain/review-comments.ts';
import ChangedFileList from './ChangedFileList.vue';
import CommitList from './CommitList.vue';
import FileDiff from './FileDiff.vue';
import FileStepper from './FileStepper.vue';
import type { ChangedFileListHandle } from './handles.ts';
import { useFilePane } from './use-file-pane.ts';

// What changed in a branch, in the view chosen, and the diff of the file chosen. When a read fails, what was last read stays, with the
// reason above it.
const {
  changes,
  changesFailure,
  readAt,
  branchKey,
  commit,
  groups,
  file,
  unchangedPath,
  place,
  diff,
  diffFailure,
  viewed,
  viewedCheckFailed,
  isViewed,
  codeTheme,
  comments,
  canComment,
  fileCommentCounts,
  commitCommentCounts,
  isOutside,
  isWaiting,
  isReading,
} = defineProps<{
  changes: BranchChanges | undefined;
  changesFailure: ReadFailure;
  // The time beside Refresh: when GitHub was last read, as the files are read again every few seconds.
  readAt: number;
  branchKey: string;
  commit: BranchCommit | undefined;
  groups: readonly FileGroup[];
  file: FileChoice | undefined;
  // A file that the window asked to show, where nothing changes.
  unchangedPath: string | null;
  // Another number for each branch, view, commit and file that the user goes to: its diff starts at the top.
  place: number;
  diff: DiffOfFile | undefined;
  diffFailure: ReadFailure;
  viewed: { marked: boolean; canToggle: boolean };
  viewedCheckFailed: boolean;
  isViewed: (file: FileChoice) => boolean;
  codeTheme: CodeViewerTheme;
  // The comments that the diff can show, and how many the user wrote in each file and in each commit.
  comments: readonly FileComment[];
  canComment: boolean;
  fileCommentCounts: ReadonlyMap<ChangedFile, number>;
  commitCommentCounts: ReadonlyMap<string, number>;
  // Whether the changes are those of a pull request outside the project, which has no worktree here.
  isOutside: boolean;
  // Whether the user waits for the files, and whether they wait for any read.
  isWaiting: boolean;
  isReading: boolean;
}>();
const emit = defineEmits<{
  chooseCommit: [commit: BranchCommit];
  chooseFile: [file: FileChoice];
  viewed: [marked: boolean];
  comment: [action: CommentAction];
  refresh: [];
}>();
// What is above the views: the choice of the branch, and what the user does with it.
defineSlots<{ default?(): unknown }>();
const view = defineModel<ChangesViewId | null>('view', { required: true });
const layout = defineModel<FileLayout>('layout', { required: true });
const files = useFilePane(
  () => groups,
  () => fileCommentCounts,
  () => branchKey,
  layout,
  (file) => isViewed(file),
);
const { query } = files;
const filePane = useTemplateRef<ChangedFileListHandle>('file-pane');
const step = computed(() => (file ? findFileStep(files.shown.value, file) : null));

async function stepTo(choice: FileChoice): Promise<void> {
  emit('chooseFile', choice);
  await nextTick();
  filePane.value?.revealChoice();
}

const missingBase = computed(() => (changes && view.value ? describeMissingBase(view.value, changes) : null));
const noDiffMessage = computed(() => {
  if (!changes || !view.value) return null;
  if (unchangedPath !== null) return text('projects.changes.fileUnchanged', { file: unchangedPath });
  if (isOutside && view.value === 'uncommitted') return text('projects.changes.outsideUncommitted');
  return describeNoDiff(view.value, changes, commit);
});
</script>

<template>
  <div class="changes-panel">
    <slot />
    <BaseToolbar class="views-toolbar">
      <template #title>
        <BaseSegmentedControl v-model="view" :label="text('projects.changes.viewsLabel')" :options="CHANGES_VIEWS" />
      </template>
      <BaseRefreshButton :read-at="readAt" :is-reading="isReading" @click="emit('refresh')" />
    </BaseToolbar>
    <BaseErrorMessage :key="changesFailure.count" :error="changesFailure.error" />
    <BaseWarningText v-if="isOutside" class="warning" :message="text('projects.changes.outsideNote')" />
    <BaseWarningText v-if="missingBase" class="warning" :message="missingBase" />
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
          ref="file-pane"
          v-model="layout"
          v-model:query="query"
          class="files"
          :groups="files.shown.value"
          :chosen="file"
          :file-count="files.fileCount.value"
          :progress="files.progress.value"
          :viewed-check-failed="viewedCheckFailed"
          :has-folders="files.hasFolders.value"
          :has-expanded="files.hasExpanded.value"
          @choose="emit('chooseFile', $event)"
          @toggle="files.toggle"
          @toggle-all="files.toggleAll"
        />
      </div>
      <FileDiff
        :place="place"
        :path="file?.file.path"
        :commit="file?.scope.kind === 'commit' ? commit?.shortHash : undefined"
        :diff="diff"
        :failure="diffFailure"
        :code-theme="codeTheme"
        :message="noDiffMessage"
        :comments="comments"
        :can-comment="canComment"
        :viewed="viewed"
        @comment="emit('comment', $event)"
        @viewed="emit('viewed', $event)"
      >
        <template #stepper>
          <FileStepper v-if="step" :step="step" @choose="stepTo" />
        </template>
      </FileDiff>
    </div>
  </div>
</template>

<style scoped lang="scss">
.changes-panel {
  container-type: inline-size;
  overflow: auto;
}

// In a narrow window, the refresh button goes below the views.
.views-toolbar {
  flex-wrap: wrap;
}

.warning {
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

@container (max-width: 440px) {
  .changes-body {
    grid-template-columns: minmax(0, 1fr);
    // At high zoom, let the pane scroll and leave room for file rows below the wrapped controls.
    grid-template-rows: minmax(24rem, 0.6fr) minmax(12rem, 1fr);
    min-height: 36rem;
  }

  .changes-lists {
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }

  .commits {
    max-height: 5rem;
  }
}
</style>
