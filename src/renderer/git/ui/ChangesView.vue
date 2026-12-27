<script setup lang="ts">
import { computed } from 'vue';
import { useChanges } from '../application/use-changes.ts';
import { useCommentSending } from '../application/use-comment-sending.ts';
import { useCommentedFiles } from '../application/use-commented-files.ts';
import { usePullRequest } from '../application/use-pull-request.ts';
import { usePullRequestAsking } from '../application/use-pull-request-asking.ts';
import { canComment } from '../domain/pull-requests.ts';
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
  comments: review,
  choice,
  diff,
  diffFailure,
  isWaiting: isWaitingForChanges,
  refresh: refreshChanges,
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
const {
  offer,
  failure: offerFailure,
  readAt,
  isWaiting: isWaitingForGithub,
  refresh: refreshPullRequest,
  open: openPullRequest,
} = usePullRequest(projectId, { worktreePath, changes, changesFailure }, () => isShown);
const { isAsked, isAsking, isAnswered, failure: askingFailure, ask } = usePullRequestAsking(projectId, { worktreePath, branches, offer });
const openCount = computed(() => review.comments.value.filter((comment) => isWritten(comment) && !isReady(comment)).length);

function refresh(): void {
  void refreshChanges();
  void refreshPullRequest();
}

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
    :can-comment="file !== undefined && canComment(offer, file.scope)"
    :file-comment-counts="fileCounts"
    :commit-comment-counts="commitCounts"
    :is-waiting="isWaitingForChanges"
    :is-reading="isWaitingForChanges || isWaitingForGithub"
    @choose-commit="chooseCommit"
    @choose-file="chooseFile"
    @comment="comment"
    @refresh="refresh"
  >
    <ReviewBar
      :offer="offer"
      :offer-failure="offerFailure"
      :is-asked="isAsked"
      :is-asking="isAsking"
      :is-answered="isAnswered"
      :asking-failure="askingFailure"
      :ready-count="ready.length"
      :open-count="openCount"
      :sent-count="sentCount"
      :is-sending="isSending"
      :failure="sendingFailure"
      @open-pull-request="openPullRequest"
      @ask-for-pull-request="ask"
      @send="send"
    />
  </ChangesPanel>
</template>
