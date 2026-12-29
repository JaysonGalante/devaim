<script setup lang="ts">
import { computed, inject, nextTick, provide, shallowRef, useTemplateRef, watch } from 'vue';
import { useChosenTheme } from '#renderer/code-viewer-themes/index.ts';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { describeIssueReference } from '#renderer/projects/index.ts';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { listNamedMedia, useDarkScheme } from '#renderer/shared/widgets/index.ts';
import { BaseButton, BaseErrorMessage, BaseLinkButton, BaseStatusMessage, BaseWarningText } from '#renderer/shared/ui/index.ts';
import type { Project, UserMessage } from '#shared/contract';
import { DEFAULT_AGENT_ID, isUnstarted } from '#shared/conversation-changes.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { useAgentStart } from '../application/use-agent-start.ts';
import { useConversationActions } from '../application/use-conversation-actions.ts';
import { useConversation } from '../application/use-conversation.ts';
import { useFileSearch } from '../application/use-file-search.ts';
import { useMessageDraft } from '../application/use-message-draft.ts';
import { useNamedMedia } from '../application/use-named-media.ts';
import { describeRequest } from '../domain/devaim-requests.ts';
import type { ChangedFilePlace } from '../domain/edited-files.ts';
import { type TimelineItem, buildTimeline } from '../domain/timeline.ts';
import AgentMark from './AgentMark.vue';
import AgentTurn from './AgentTurn.vue';
import MessageForm from './MessageForm.vue';
import NewConversationDialog from './NewConversationDialog.vue';
import PermissionCard from './PermissionCard.vue';
import QuestionCard from './QuestionCard.vue';
import StartBanner from './StartBanner.vue';
import StartCard from './StartCard.vue';
import UserMessageBubble from './UserMessageBubble.vue';
import type { MessageFormHandle } from './handles.ts';
import { AGENT_RUN_COUNT, IS_CONVERSATION_SHOWN } from './conversation-state.ts';
import { useEndInView } from './use-end-in-view.ts';
import { useFileDrop } from './use-file-drop.ts';

// The Agent tab: the conversation of a project with its agent, what the agent asks, and where the user writes.
const { project, isShown, canStart } = defineProps<{
  project: Project;
  // Whether the user sees the tab.
  isShown: boolean;
  // False while the user does not see the project, or while it moves.
  canStart: boolean;
}>();
// start tells that devaim starts the agent by itself.
const emit = defineEmits<{ start: []; openInChanges: [file: ChangedFilePlace] }>();

const UNFOLDING_MS = 200;
const NO_SUB_AGENTS: readonly string[] = [];
// The message shows a little after the agent has it.
const SHOWN_MS = 300;

const render = useText();
const desktop = inject(DESKTOP_GATEWAY);
const isDark = useDarkScheme();
const { theme: codeTheme } = useChosenTheme(() => isDark.value);
const region = useTemplateRef<HTMLElement>('region');
const form = useTemplateRef<MessageFormHandle>('form');
const cards = useTemplateRef<HTMLElement[]>('cards');
const opened = useConversation(project.id);
const { conversation, state, error: startError, open, restart, startNew } = opened;
const draft = useMessageDraft();
// The text is a model of the form, which a template takes at the top level only.
const { text: draftText, uploads, isBlank } = draft;
const {
  isSending,
  isStopping,
  isAnswering,
  error,
  failures,
  send,
  startOnBrief,
  switchAgent,
  attach,
  stop,
  takeBack,
  answerPermission,
  answerQuestions,
} = useConversationActions(project.id, opened, draft);
const fileQuery = shallowRef<string | null>(null);
const { files: foundFiles, isSearching } = useFileSearch(project.id, () => fileQuery.value);
useAgentStart(() => project, opened, {
  canStart: () => canStart,
  onStart: () => {
    emit('start');
  },
});

const target = computed(() => (project.issue.source === 'github' ? describeIssueReference(project.issue) : project.issue.title));
const items = computed((last?: TimelineItem[]) => buildTimeline(conversation.value?.entries ?? [], last));
const isWorking = computed(() => conversation.value?.isWorking ?? false);
// The same list until it changes, so that a word of the agent draws no other turn again.
const workingSubAgentIds = computed(() => conversation.value?.workingSubAgentIds ?? NO_SUB_AGENTS);
const turns = computed(() => items.value.filter((item) => item.kind === 'agent-turn'));
const namedMedia = useNamedMedia(project.id, {
  readTurns: () => turns.value,
  readNames: listNamedMedia,
  isWorking: () => isWorking.value,
});
const runCount = shallowRef(0);
provide(AGENT_RUN_COUNT, runCount);
provide(
  IS_CONVERSATION_SHOWN,
  computed(() => isShown),
);
watch(state, (next) => {
  if (next === 'running') runCount.value += 1;
});
const requests = computed(() => conversation.value?.requests ?? []);
const hasWorked = shallowRef(false);
watch(isWorking, (isNow) => {
  hasWorked.value ||= isNow;
});

// The buttons of a request go with it, and Stop goes with the work. The keyboard goes back to the message, unless the user went
// on elsewhere.
watch(
  [requests, isWorking],
  () => {
    if (document.activeElement === document.body) form.value?.focus();
  },
  { flush: 'post' },
);

const status = computed((): Text | null => {
  if (state.value === 'starting') return text('conversations.tab.starting');
  if (state.value === 'ended') return text('conversations.tab.agentEnded');
  if (requests.value.length > 0) return text('conversations.tab.waiting');
  if (isWorking.value) return text('conversations.tab.working');
  // The conversation says by itself that the user stopped the agent, or that it failed.
  return hasWorked.value && items.value.at(-1)?.kind === 'agent-turn' ? text('conversations.tab.resting') : null;
});
// The state of the agent comes under what was said.
const { follow, noteGesture, pause, resume, goToEnd, holdCard } = useEndInView(region, () => [
  conversation.value,
  status.value,
  turns.value.map(namedMedia.find),
]);
// Each request says again that the agent waits, in the same words.
const askedCount = shallowRef(0);
watch(
  () => requests.value[0]?.id,
  (id) => {
    if (id !== undefined) askedCount.value += 1;
  },
);
// The user reads what the agent asks before they answer.
watch(
  () => requests.value[0]?.id,
  () =>
    nextTick(() => {
      holdCard(cards.value?.[0] ?? null);
    }),
  { flush: 'post' },
);

// What the user unfolds stays where it is, even while the agent writes. The toggle event comes a little after the click, and the
// details are drawn after it. A click on a link of the line unfolds nothing.
function pauseToUnfold({ target: clicked }: MouseEvent): void {
  if (!(clicked instanceof Element) || !clicked.closest('summary, [aria-expanded]')) return;
  pause();
  setTimeout(resume, UNFOLDING_MS);
}

function resumeOnceDrawn(): void {
  requestAnimationFrame(resume);
}

const isTurning = computed(() => state.value === 'starting' || (isWorking.value && requests.value.length === 0));

// Whether devaim asks to start. The answer of the user shows a little after the agent has it.
const isAnswered = shallowRef(false);
const isAsking = computed(
  () => state.value === 'running' && conversation.value !== null && isUnstarted(conversation.value) && !isAnswered.value,
);

// The user wants to see the answer, even when they read higher.
function say(action: () => Promise<void>): void {
  isAnswered.value = true;
  goToEnd(
    action()
      .then(() => new Promise<void>((resolve) => setTimeout(resolve, SHOWN_MS)))
      .finally(() => {
        isAnswered.value = false;
      }),
  );
}

const isLeaving = shallowRef(false);

// An agent that works stops first, so devaim asks.
function askNewConversation(): void {
  if (isWorking.value) isLeaving.value = true;
  else void startNewConversation();
}

async function startNewConversation(): Promise<void> {
  isLeaving.value = false;
  await startNew();
  // The user may have gone on elsewhere meanwhile.
  if (document.activeElement === document.body || form.value?.hasFocus()) form.value?.focus();
}

const drop = useFileDrop((files) => {
  void attach(files);
  form.value?.focus();
});

// A message can be files alone.
function nameMessage({ text: words, attachments, request }: UserMessage): string {
  if (request) return render(describeRequest(request));
  return (
    words || attachments.map(({ kind, name }) => name ?? render(text(`conversations.media.${kind === 'file' ? 'image' : kind}`))).join(', ')
  );
}

function openLink(url: string): void {
  void desktop?.openExternal(url);
}

defineExpose({
  focus: () => {
    form.value?.focus();
  },
  hasFocus: () => form.value?.hasFocus() ?? false,
} satisfies MessageFormHandle);
</script>

<template>
  <section
    class="conversation"
    :class="{ 'is-dropping': drop.isOver.value }"
    @dragover="drop.onDragover"
    @dragleave="drop.onDragleave"
    @drop="drop.onDrop"
  >
    <div
      ref="region"
      class="conversation-scroll"
      role="region"
      tabindex="0"
      :aria-label="render(text('conversations.tab.conversation'))"
      @scroll="follow"
      @wheel.passive="noteGesture"
      @keydown="noteGesture"
      @pointerdown="noteGesture"
      @touchmove.passive="noteGesture"
      @click.capture="pauseToUnfold"
      @toggle.capture="resumeOnceDrawn"
    >
      <StartBanner v-if="conversation" :target="target" :branch="project.branch" />
      <template v-for="item in items" :key="item.id">
        <AgentTurn
          v-if="item.kind === 'agent-turn'"
          :project="project"
          :turn="item"
          :is-working="isWorking"
          :working-sub-agent-ids="workingSubAgentIds"
          :code-theme="codeTheme"
          :named-media="namedMedia.find(item)"
          @open-link="openLink"
          @open-in-changes="emit('openInChanges', $event)"
        />
        <UserMessageBubble v-else-if="item.kind === 'user-message'" :project-id="project.id" :message="item" />
        <BaseWarningText v-else-if="item.kind === 'failed-run'" :message="text('conversations.tab.failedRun', { reason: item.reason })" />
        <p v-else class="conversation-note muted">
          <AppText :text="item.kind === 'summary' ? text('conversations.tab.summary') : text('conversations.tab.stoppedRun')" />
        </p>
      </template>
      <div v-for="request in requests" :key="request.id" ref="cards">
        <PermissionCard
          v-if="request.kind === 'permission'"
          :request="request"
          :is-busy="isAnswering"
          @answer="answerPermission(request.id, $event)"
        />
        <QuestionCard v-else :request="request" :is-busy="isAnswering" @answer="answerQuestions(request.id, $event)" />
      </div>
      <UserMessageBubble v-for="message in conversation?.waitingMessages" :key="message.id" :project-id="project.id" :message="message">
        <p class="waiting-note muted">
          <AppText :text="text('conversations.message.waiting')" />
          <BaseLinkButton
            :label="text('conversations.message.cancel')"
            :aria-label="text('conversations.message.cancelLabel', { message: nameMessage(message) })"
            @click="takeBack(message.id)"
          />
        </p>
      </UserMessageBubble>
      <StartCard v-if="isAsking" @start="say(startOnBrief)" />
      <div class="conversation-status">
        <AgentMark v-if="isTurning" is-turning />
        <BaseStatusMessage :message="status" :announcement="askedCount" is-small />
      </div>
      <div v-if="startError" class="start-failure">
        <BaseErrorMessage :error="startError" />
        <!-- The agent cannot start on a conversation that is gone. -->
        <BaseButton
          v-if="startError.key === 'errors.agents.conversationGone'"
          :label="text('conversations.tab.new')"
          @click="startNewConversation"
        />
        <BaseButton v-else :label="text('conversations.tab.start')" @click="open" />
      </div>
    </div>
    <BaseErrorMessage class="action-failure" :error="error" :announcement="failures" />
    <MessageForm
      ref="form"
      v-model="draftText"
      :uploads="uploads"
      :is-blank="isBlank"
      :agents="conversation?.choices.agents ?? []"
      :agent-id="conversation?.agentId ?? DEFAULT_AGENT_ID"
      :commands="conversation?.choices.commands ?? []"
      :files="foundFiles"
      :is-searching="isSearching"
      :failures="failures"
      :is-working="isWorking"
      :is-sending="isSending"
      :is-stopping="isStopping"
      :is-starting="state === 'starting'"
      @send="say(send)"
      @stop="stop"
      @restart="restart"
      @start-new="askNewConversation"
      @switch-agent="switchAgent"
      @search="fileQuery = $event"
      @mention="draft.mention"
      @attach="attach"
      @detach="draft.detach"
    />
    <NewConversationDialog v-if="isLeaving" @confirm="startNewConversation" @close="isLeaving = false" />
  </section>
</template>

<style scoped lang="scss">
.conversation {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.conversation.is-dropping {
  box-shadow: inset 0 0 0 var(--border-width-thick) var(--accent);
}

.conversation-scroll {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 0;
  padding: var(--space-4);
  overflow-y: auto;
  // Its size comes from the panel. Otherwise the browser measures the whole conversation again at each word of the agent.
  contain: strict;
  container-type: size;
}

// The edge of the window would cut its ring.
.conversation-scroll:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}

// The end of the conversation stays in view by useEndInView().
.conversation-scroll > * {
  flex: none;
  overflow-anchor: none;
}

.conversation-note {
  margin: 0;
  font-size: var(--font-size-sm);
  text-align: center;
}

.waiting-note {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: var(--space-1) 0 0;
  font-size: var(--font-size-xs);
}

.conversation-status {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.start-failure {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
}

.action-failure {
  margin: 0;
  padding: var(--space-2) var(--space-4) 0;
}
</style>
