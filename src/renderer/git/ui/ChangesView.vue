<script setup lang="ts">
import { computed } from 'vue';
import { useChanges } from '../application/use-changes.ts';
import { useCommentSending } from '../application/use-comment-sending.ts';
import { useCommentedFiles } from '../application/use-commented-files.ts';
import { type CommentAction, describeOrigin, isReady, isWritten } from '../domain/review-comments.ts';
import ChangesPanel from './ChangesPanel.vue';
import ReviewBar from './ReviewBar.vue';

// The Changes tab of a project, whose workspace mounts it the first time the tab shows, and keeps it until it closes.
// isShown tells whether the user sees it: the changes are read again and again only then.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const {
  branches,
  worktreePath,
  changes,
  changesFailure,
  readAt,
  comments: review,
  choice,
  diff,
  diffFailure,
  isWaiting,
  refresh,
} = useChanges(projectId, () => isShown);
const { view, commit, groups, file, place, chooseCommit, chooseFile } = choice;
const { fileComments, fileCounts, commitCounts } = useCommentedFiles(changes, review.comments, choice);
const {
  ready,
  isSending,
  failure: sendingFailure,
  sentCount,
  send,
} = useCommentSending(projectId, review, { worktreePath, branches, place });
const openCount = computed(() => review.comments.value.filter((comment) => isWritten(comment) && !isReady(comment)).length);

function comment(action: CommentAction): void {
  if (!file.value) return;
  const { file: shownFile, scope } = file.value;
  // The file on screen and the place of the comment go together, so that what the agent does next takes neither away.
  chooseFile(file.value);
  review.act(action, { path: shownFile.path, isUntracked: shownFile.isUntracked, origin: describeOrigin(scope, commit.value) });
}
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
    :comments="fileComments"
    :file-comment-counts="fileCounts"
    :commit-comment-counts="commitCounts"
    :is-waiting="isWaiting"
    @choose-commit="chooseCommit"
    @choose-file="chooseFile"
    @comment="comment"
    @refresh="refresh"
  >
    <ReviewBar
      :ready-count="ready.length"
      :open-count="openCount"
      :sent-count="sentCount"
      :is-sending="isSending"
      :failure="sendingFailure"
      @send="send"
    />
  </ChangesPanel>
</template>
