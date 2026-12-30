<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useChosenTheme } from '#renderer/code-viewer-themes/index.ts';
import { useDarkScheme } from '#renderer/shared/widgets/index.ts';
import { useAnotherPullRequest } from '../application/use-another-pull-request.ts';
import { useChanges } from '../application/use-changes.ts';
import { useCommentSending } from '../application/use-comment-sending.ts';
import { useCommentedFiles } from '../application/use-commented-files.ts';
import { useProjectBranches } from '../application/use-project-branches.ts';
import { usePullRequest } from '../application/use-pull-request.ts';
import { usePullRequestAsking } from '../application/use-pull-request-asking.ts';
import { useUncommittedCounts } from '../application/use-uncommitted-counts.ts';
import { describeStackPlace } from '../domain/branch-stack.ts';
import { canComment } from '../domain/pull-requests.ts';
import { type CommentAction, describeOrigin, isReady, isWritten } from '../domain/review-comments.ts';
import BranchPicker from './BranchPicker.vue';
import ChangesPanel from './ChangesPanel.vue';
import ReviewBar from './ReviewBar.vue';
import SendDialog from './SendDialog.vue';

// The Changes tab of a project, whose workspace mounts it the first time the tab shows, and keeps it until it closes.
// isShown tells whether the user sees it: the changes are read again and again only then.
// lastShow is a new object each time that the tab shows. Its item is the worktree of the branch to show, when the window asks for
// one, such as the one whose CI failed. It becomes the branch chosen, as if the user had picked it. Its file is one to open there.
const { projectId, isShown, lastShow } = defineProps<{
  projectId: string;
  isShown: boolean;
  lastShow?: { readonly item?: string | null; readonly file?: string | null } | null;
}>();

const branches = useProjectBranches(projectId, () => isShown);
const { entries, chosen, chosenKey, hasSeveral, github } = branches;
const {
  changes,
  changesFailure,
  comments: review,
  choice,
  askedFile,
  diff,
  diffFailure,
  viewed,
  viewedCheckFailed,
  isWaiting: isWaitingForChanges,
  refresh: refreshChanges,
} = useChanges(projectId, branches, () => isShown);
const { view, layout, commit, groups, file, place, chooseCommit, chooseFile } = choice;
const { fileComments, fileCounts, commitCounts } = useCommentedFiles(changes, review.comments, choice);
const sending = useCommentSending(projectId, review, { branches, place, isShown: () => isShown });
const { ready, request, isConfirming, isSending, failure: sendingFailure, sentCount } = sending;
const { offer, open: openPullRequest } = usePullRequest(branches, { changes, changesFailure });
const { isAsked, isAsking, isAnswered, failure: askingFailure, ask } = usePullRequestAsking(projectId, branches, offer);
const { top, isAsked: isAnotherAsked, failure: anotherFailure, ask: askForAnother } = useAnotherPullRequest(projectId, branches);
const isDark = useDarkScheme();
const { theme: codeTheme } = useChosenTheme(() => isDark.value);
const isPicking = ref(false);
const uncommittedCounts = useUncommittedCounts(projectId, () => isShown && isPicking.value);
const openCount = computed(() => review.comments.value.filter((comment) => isWritten(comment) && !isReady(comment)).length);
const isOutside = computed(() => chosen.value?.worktreePath === null);
const stackPlace = computed(() => (hasSeveral.value && chosen.value ? describeStackPlace(chosen.value, entries.value) : null));

watch(
  () => lastShow,
  (show) => {
    if (show?.item) chosenKey.value = show.item;
    if (show?.file) askedFile.open(show.file);
  },
  { immediate: true },
);

function refresh(): void {
  void refreshChanges();
  void github.refresh();
}

function pickBranch(): void {
  isPicking.value = true;
  branches.readAgain();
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
    v-model:view="view"
    v-model:layout="layout"
    :changes="changes"
    :changes-failure="changesFailure"
    :read-at="github.readAt.value"
    :branch-key="chosenKey"
    :commit="commit"
    :groups="groups"
    :file="file"
    :unchanged-path="askedFile.unchangedPath.value"
    :place="place"
    :diff="diff"
    :diff-failure="diffFailure"
    :viewed="viewed.chosen.value"
    :viewed-check-failed="viewedCheckFailed"
    :is-viewed="viewed.isViewed"
    :code-theme="codeTheme"
    :comments="fileComments"
    :can-comment="file !== undefined && canComment(offer, file.scope)"
    :file-comment-counts="fileCounts"
    :commit-comment-counts="commitCounts"
    :is-outside="isOutside"
    :is-waiting="isWaitingForChanges"
    :is-reading="isWaitingForChanges || github.isWaiting.value"
    @choose-commit="chooseCommit"
    @choose-file="chooseFile"
    @viewed="viewed.setViewed"
    @comment="comment"
    @refresh="refresh"
  >
    <BranchPicker
      v-if="hasSeveral && chosen"
      :entries="entries"
      :chosen="chosen"
      :has-pull-requests="github.hasRepository.value"
      :comment-counts="review.counts.value"
      :uncommitted-counts="uncommittedCounts"
      :top="top"
      :is-asked="isAnotherAsked"
      :asking-failure="anotherFailure"
      @choose="chosenKey = $event"
      @ask="askForAnother"
      @opened="pickBranch"
      @closed="isPicking = false"
    />
    <ReviewBar
      :offer="offer"
      :place="stackPlace"
      :offer-failure="github.failure.value"
      :is-asked="isAsked"
      :is-asking="isAsking"
      :is-answered="isAnswered"
      :asking-failure="askingFailure"
      :another-failure="anotherFailure"
      :ready-count="ready.length"
      :open-count="openCount"
      :sent-count="sentCount"
      :is-sending="isSending"
      :failure="sendingFailure"
      @open-pull-request="openPullRequest"
      @ask-for-pull-request="ask"
      @send="sending.send"
    />
    <SendDialog v-if="request" v-model:open="isConfirming" :request="request" @send="sending.confirm" />
  </ChangesPanel>
</template>
