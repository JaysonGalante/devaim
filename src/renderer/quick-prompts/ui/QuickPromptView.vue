<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, inject, nextTick, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { ModelPicker, type ModelSelection, describeModelWarning, describeSelection, useModelList } from '#renderer/agents/index.ts';
import { useChosenTheme } from '#renderer/code-viewer-themes/index.ts';
import {
  AgentTurn,
  PermissionCard,
  RunHeader,
  type TimelineItem,
  UserMessageBubble,
  buildTimeline,
  findRunState,
  useEndInView,
  useRunTime,
} from '#renderer/conversations/index.ts';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { describeIssueReference, useProjects } from '#renderer/projects/index.ts';
import { SETTINGS_GATEWAY, formatRepositoryName, settingsQuery } from '#renderer/settings/index.ts';
import { AppText } from '#renderer/shared/i18n/index.ts';
import {
  BaseArticleCard,
  BaseButton,
  BaseErrorMessage,
  BaseField,
  BaseHint,
  BaseIcon,
  BaseInlineField,
  BaseLinkButton,
  BaseMenu,
  BasePill,
  BasePillPopover,
  BaseSwitch,
  BaseTextarea,
  BaseViewHeader,
  type TextareaHandle,
} from '#renderer/shared/ui/index.ts';
import { useDarkScheme } from '#renderer/shared/widgets/index.ts';
import type { QuickPromptContextChoice, QuickPromptFile, QuickPromptHandoff, Repository, Settings } from '#shared/contract';
import { EMPTY_CONVERSATION } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { rawText, text } from '#shared/i18n/text.ts';
import { readQuickPromptCitation } from '#shared/quick-prompt-citations.ts';
import { usePromptDrafts } from '../application/prompt-drafts.ts';
import { useQuickPrompt } from '../application/use-quick-prompt.ts';
import { promptProjectNames, promptTitle } from '../domain/prompt-labels.ts';
import QuickPromptContextDialog from './QuickPromptContextDialog.vue';
import QuickPromptFileDialog from './QuickPromptFileDialog.vue';
import QuickPromptHandoffDialog from './QuickPromptHandoffDialog.vue';

const { id, isShown, focusRequest } = defineProps<{ id: string; isShown: boolean; focusRequest: object }>();
const emit = defineEmits<{
  back: [projectId: string];
  deleted: [];
  handedOff: [projectId: string];
  free: [promptId: string, handoff: QuickPromptHandoff];
}>();
const desktop = inject(DESKTOP_GATEWAY);
const settingsGateway = inject(SETTINGS_GATEWAY);
if (!settingsGateway) throw new Error('The settings gateway is not provided.');
const projects = useProjects();
const settingsState = useQuery(settingsQuery(settingsGateway));
const settings = computed<Settings | undefined>(() => settingsState.data.value);
const repositories = computed(() => settings.value?.repositories ?? []);
const {
  view,
  error,
  pending,
  isAnswering,
  send,
  choose,
  save,
  retrySave,
  answer,
  stop,
  deletePrompt,
  readFile,
  previewHandoff,
  sendHandoff,
} = useQuickPrompt(id);
const modelList = useModelList('quick-prompt', () => isShown);
const prompt = computed(() => view.value?.prompt);
const conversation = computed(() => view.value?.conversation ?? EMPTY_CONVERSATION);
const title = computed(() => (prompt.value ? promptTitle(prompt.value) : text('quickPrompts.new')));
const items = computed<TimelineItem[]>((last) => buildTimeline(conversation.value.entries, last));
const duration = useRunTime(
  () => conversation.value.lastRun,
  () => isShown,
);
const isWorking = computed(() => conversation.value.isWorking || view.value?.hasPendingQuestion || pending.value === 'send');
const canShare = computed(() => !isWorking.value && pending.value === null);
const isMinimized = shallowRef(true);
const isDark = useDarkScheme();
const { theme } = useChosenTheme(() => isDark.value);
const origin = computed(() => projects.value.find(({ id: projectId }) => projectId === prompt.value?.originProjectId));
const attached = computed(() => {
  const context = prompt.value?.context;
  return context?.kind === 'project' ? projects.value.find(({ id }) => id === context.projectId) : undefined;
});
const issueLabel = computed(() =>
  attached.value?.issue.source === 'github' ? describeIssueReference(attached.value.issue) : rawText(attached.value?.issue.title ?? ''),
);
const projectNames = computed(() => attached.value && promptProjectNames(attached.value, projects.value));
const addLabel = computed(() => text('quickPrompts.add', { project: projectNames.value?.option ?? issueLabel.value }));
const attachedRepository = computed(() => {
  const context = prompt.value?.context;
  return context?.kind === 'repository' ? repositories.value.find(({ id }) => id === context.repositoryId) : undefined;
});
const contextMissing = computed(() => {
  if (view.value?.isContextAvailable === false) return true;
  const context = prompt.value?.context;
  if (context?.kind === 'project') return !attached.value;
  return context?.kind === 'repository' && !attachedRepository.value;
});
const modelLabel = computed(() => describeSelection(prompt.value?.settings ?? { model: null, variant: null }, modelList.value));
const modelWarning = computed(() => describeModelWarning(prompt.value?.settings.model ?? null, modelList.value));
const field = useTemplateRef<TextareaHandle>('message');
const titleId = useId();
const conversationId = useId();
const region = useTemplateRef<HTMLElement>('region');
const cards = useTemplateRef<HTMLElement[]>('cards');
const drafts = usePromptDrafts();
const draft = shallowRef(drafts.read(id));
const canSend = computed(
  () => canShare.value && !view.value?.isDeletionPending && !contextMissing.value && !modelWarning.value && draft.value.trim() !== '',
);
const actionError = shallowRef<unknown>(null);
const contextOpen = shallowRef(false);
const preview = shallowRef<{ file: QuickPromptFile; line: number } | null>(null);
const handoff = shallowRef<{ preview: QuickPromptHandoff; free: boolean } | null>(null);
const scroll = useEndInView(region, () => [conversation.value, view.value?.offer]);

const choices = computed(() => [
  { value: 'none', label: text('quickPrompts.none'), context: { kind: 'none' } as const },
  ...projects.value.map((project) => ({
    value: `project:${project.id}`,
    label: text('quickPrompts.projectOption', { name: promptProjectNames(project, projects.value).option }),
    context: { kind: 'project', projectId: project.id } as const,
  })),
  ...repositories.value.map((repository) => ({
    value: `repository:${repository.id}`,
    label: text('quickPrompts.repositoryOption', { name: repositoryName(repository), branch: repository.baseBranch }),
    context: { kind: 'repository', repositoryId: repository.id, fetch: false } as const,
  })),
]);
const selectedContext = computed(() => {
  const context = prompt.value?.context;
  if (context?.kind === 'project' && attached.value) return `project:${context.projectId}`;
  if (context?.kind === 'repository' && !contextMissing.value) return `repository:${context.repositoryId}`;
  return 'none';
});

watch(
  draft,
  (message) => {
    drafts.update(id, message);
  },
  { flush: 'sync' },
);
watch(
  () => view.value?.acceptedSubmissionId,
  (submissionId) => {
    if (submissionId && drafts.isSubmitted(id, submissionId)) draft.value = '';
  },
  { immediate: true },
);
watch(
  [() => focusRequest, () => Boolean(view.value)],
  async () => {
    if (!isShown) return;
    await nextTick();
    field.value?.focus();
  },
  { immediate: true, flush: 'post' },
);
// Stop, permission and retry buttons can disappear. Leave focus alone if the user moved on.
watch([isWorking, () => conversation.value.requests, () => view.value?.hasSaveError], restoreComposerFocus, { flush: 'post' });
watch(
  () => conversation.value.requests[0]?.id,
  async () => {
    await nextTick();
    scroll.holdCard(cards.value?.[0] ?? null);
  },
  { flush: 'post' },
);

function restoreComposerFocus(): void {
  if (isShown && document.activeElement === document.body) field.value?.focus();
}

function repositoryName(repository: Repository): string {
  const name = formatRepositoryName(repository.path);
  const ambiguous = repositories.value.some((other) => other.id !== repository.id && formatRepositoryName(other.path) === name);
  return ambiguous ? repository.path : name;
}

async function submit(): Promise<void> {
  if (!canSend.value) return;
  const message = draft.value.trim();
  // Send becomes disabled before the agent starts.
  if (isShown) field.value?.focus();
  actionError.value = null;
  const submissionId = crypto.randomUUID();
  drafts.update(id, draft.value, submissionId);
  const sending = send(message, submissionId);
  scroll.goToEnd(sending);
  await sending;
}

function composerKey(event: KeyboardEvent): void {
  if (event.isComposing || event.repeat) return;
  if (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    void submit();
  } else if (event.key === 'Escape' && isWorking.value) {
    event.preventDefault();
    void stop();
  }
}

async function attach(context: QuickPromptContextChoice): Promise<void> {
  if (!(await choose(context))) return;
  contextOpen.value = false;
  await nextTick();
  restoreComposerFocus();
}

function switchModel(selection: ModelSelection): void {
  if (prompt.value) void save({ ...prompt.value.settings, ...selection });
}

function setAutoMode(isAutoMode: boolean): void {
  if (prompt.value) void save({ ...prompt.value.settings, isAutoMode });
}

async function openLink(address: string): Promise<void> {
  const citation = readQuickPromptCitation(address);
  if (!citation) {
    await desktop?.openExternal(address);
    return;
  }
  const file = await readFile(citation.id);
  if (file) preview.value = { file, line: citation.line };
  else if (file === null) actionError.value = new UserFacingError('quickPrompts.fileUnavailable');
}

async function remove(): Promise<void> {
  if (!(await deletePrompt())) return;
  drafts.forget(id);
  emit('deleted');
}

async function showHandoff(free: boolean): Promise<void> {
  const preview = await previewHandoff();
  if (preview) handoff.value = { preview, free };
}

async function confirmHandoff(): Promise<void> {
  const current = handoff.value;
  if (!current) return;
  if (current.free) {
    handoff.value = null;
    await nextTick();
    emit('free', id, current.preview);
    return;
  }
  const projectId = await sendHandoff(current.preview.id);
  if (!projectId) return;
  handoff.value = null;
  emit('handedOff', projectId);
}
</script>

<template>
  <section class="quick-prompt-page" :aria-labelledby="titleId">
    <BaseLinkButton
      v-if="origin"
      class="back-link"
      :label="text('quickPrompts.back', { project: origin.issue.title })"
      @click="emit('back', origin.id)"
    />
    <BaseViewHeader :title="title" :title-id="titleId">
      <template v-if="prompt" #details>
        <AppText :text="text('quickPrompts.context')" />
        <BasePill v-if="contextMissing" :label="text('quickPrompts.unavailable')" tone="warning" />
        <template v-else-if="attached">
          <BasePill :label="text(`domain.projectTypes.${attached.type}.label`)" />
          <BaseLinkButton
            v-if="attached.issue.url"
            :href="attached.issue.url"
            :label="issueLabel"
            @click.prevent="openLink(attached.issue.url)"
          />
          <code>{{ attached.branch }}</code>
          <BaseLinkButton :label="text('quickPrompts.changeContext')" @click="contextOpen = true" />
        </template>
        <template v-else-if="prompt.context.kind === 'repository' && attachedRepository">
          <strong>{{ repositoryName(attachedRepository) }}</strong>
          <code>{{ `origin/${prompt.context.branch}` }} · {{ prompt.context.commit.slice(0, 7) }}</code>
          <BaseLinkButton :label="text('quickPrompts.changeContext')" @click="contextOpen = true" />
        </template>
        <AppText v-else :text="text('quickPrompts.none')" />
      </template>
      <template v-if="prompt" #actions>
        <BasePillPopover
          icon="sparkle"
          :label="modelLabel"
          :aria-label="text('projects.newProject.agentPill', { agent: modelLabel })"
          :panel-label="text('projects.workspace.agentPanelLabel')"
        >
          <ModelPicker
            :model-value="prompt.settings"
            :model-list="modelList"
            :disabled="pending !== null"
            @update:model-value="switchModel"
          />
        </BasePillPopover>
        <BaseInlineField :label="text('projects.workspace.autoMode')">
          <BaseSwitch
            :model-value="prompt.settings.isAutoMode"
            :disabled="pending !== null"
            :label="text('projects.workspace.autoMode')"
            is-alone
            @update:model-value="setAutoMode"
          />
        </BaseInlineField>
        <BaseMenu
          :label="text('quickPrompts.menu')"
          :disabled="pending !== null"
          :items="[{ id: 'delete', label: text('common.delete'), isDanger: true }]"
          @select="remove"
        />
      </template>
    </BaseViewHeader>
    <div v-if="prompt" class="quick-prompt-actions">
      <BaseButton v-if="!attached || contextMissing" :label="text('quickPrompts.attach')" variant="quiet" @click="contextOpen = true" />
      <BaseButton v-else-if="view?.isInHistory" :label="addLabel" variant="quiet" :disabled="!canShare" @click="showHandoff(false)" />
      <BaseButton
        v-if="view?.isInHistory"
        :label="text('quickPrompts.free')"
        variant="quiet"
        :disabled="!canShare"
        @click="showHandoff(true)"
      />
    </div>
    <RunHeader
      v-model:is-minimized="isMinimized"
      :state="findRunState('running', conversation)"
      :asked-count="conversation.requests.length"
      :time="duration"
      :todo-list="conversation.todoList"
      :plan-progress="null"
      :usage="conversation.usage"
      :file-count="0"
    >
      <template #actions><BasePill :label="text('quickPrompts.readOnly')" /></template>
    </RunHeader>
    <div
      ref="region"
      class="quick-prompt-scroll"
      role="region"
      tabindex="0"
      :aria-labelledby="conversationId"
      @scroll="scroll.follow"
      @wheel.passive="scroll.noteGesture"
      @pointerdown="scroll.noteGesture"
      @keydown="scroll.noteGesture"
      @touchmove.passive="scroll.noteGesture"
    >
      <h2 :id="conversationId" class="visually-hidden"><AppText :text="text('conversations.tab.conversation')" /></h2>
      <ol class="quick-prompt-thread" :aria-labelledby="conversationId">
        <li v-for="item in items" :key="item.id" class="prompt-turn">
          <UserMessageBubble v-if="item.kind === 'user-message'" :project-id="id" :message="item" />
          <AgentTurn
            v-else-if="item.kind === 'agent-turn'"
            :project="{ id, worktreePath: attached?.worktreePath ?? '' }"
            :turn="item"
            :is-working="isWorking"
            :working-sub-agent-ids="[]"
            :code-theme="theme"
            :named-media="[]"
            @open-link="openLink"
          />
          <BaseErrorMessage v-else-if="item.kind === 'failed-run'" :error="text('conversations.tab.failedRun', { reason: item.reason })" />
          <p v-else class="muted">
            <AppText :text="text(item.kind === 'summary' ? 'conversations.tab.summary' : 'quickPrompts.interrupted')" />
          </p>
        </li>
        <li v-for="request in conversation.requests" :key="request.id" ref="cards">
          <PermissionCard
            v-if="request.kind === 'permission'"
            :request="request"
            :is-busy="isAnswering || pending !== null"
            @answer="answer(request.id, $event)"
          >
            <BaseHint
              :message="text('quickPrompts.permissionContext', { context: view?.activeContextLabel ?? text('quickPrompts.none') })"
            />
          </PermissionCard>
        </li>
        <li v-if="view?.offer === 'context' && (!prompt || prompt.context.kind === 'none' || contextMissing)">
          <BaseArticleCard :title="text('quickPrompts.attach')" is-named-by-title>
            <p class="muted"><AppText :text="text('quickPrompts.contextNeeded')" /></p>
            <div class="offer-actions">
              <BaseButton :label="text('quickPrompts.attach')" variant="primary" @click="contextOpen = true" />
            </div>
          </BaseArticleCard>
        </li>
        <li v-if="view?.offer === 'handoff' && view.isInHistory">
          <BaseArticleCard :title="text('quickPrompts.handoffOffer')" is-named-by-title>
            <p class="muted"><AppText :text="text('quickPrompts.handoffBody')" /></p>
            <div class="offer-actions">
              <BaseButton
                v-if="attached && !contextMissing"
                :label="addLabel"
                variant="primary"
                :disabled="!canShare"
                @click="showHandoff(false)"
              />
              <BaseButton
                :label="text('quickPrompts.free')"
                :variant="attached ? 'quiet' : 'primary'"
                :disabled="!canShare"
                @click="showHandoff(true)"
              />
            </div>
          </BaseArticleCard>
        </li>
      </ol>
    </div>
    <BaseErrorMessage :error="actionError ?? error" />
    <BaseErrorMessage v-if="view?.isDeletionPending" :error="text('errors.quickPrompts.deletionPending')" />
    <BaseErrorMessage v-if="view?.hasSaveError" :error="text('errors.quickPrompts.saveFailed')" />
    <BaseErrorMessage v-if="modelWarning" :error="modelWarning" />
    <form v-if="prompt" class="quick-prompt-composer" @submit.prevent="submit">
      <BaseField :label="text('conversations.message.label')" is-label-muted>
        <BaseTextarea
          ref="message"
          v-model="draft"
          :placeholder="text(prompt.title === null ? 'quickPrompts.hint' : 'quickPrompts.followUp')"
          is-growing
          rows="2"
          @keydown="composerKey"
        />
      </BaseField>
      <div class="composer-actions">
        <BaseButton v-if="view?.hasSaveError" :label="text('quickPrompts.retrySave')" :is-busy="pending !== null" @click="retrySave" />
        <BaseButton
          v-if="isWorking"
          :label="text('conversations.message.stop')"
          variant="danger-quiet"
          :is-busy="pending !== null && pending !== 'send'"
          @click="stop"
        />
        <BaseButton :label="text('conversations.message.send')" variant="primary" type="submit" :disabled="!canSend">
          <template #before><BaseIcon name="send" /></template>
        </BaseButton>
      </div>
    </form>
    <QuickPromptContextDialog
      v-if="contextOpen"
      :options="choices"
      :initial-selection="selectedContext"
      :is-busy="pending === 'context'"
      :is-blocked="pending !== null && pending !== 'context'"
      :error="error"
      @choose="attach"
      @close="contextOpen = false"
    />
    <QuickPromptFileDialog v-if="preview" :file="preview.file" :line="preview.line" @close="preview = null" />
    <QuickPromptHandoffDialog
      v-if="handoff"
      :title="handoff.free ? text('quickPrompts.free') : text('quickPrompts.add', { project: projectNames?.destination ?? issueLabel })"
      :transcript="handoff.preview.transcript"
      :is-for-free-project="handoff.free"
      :is-busy="pending === 'handoff'"
      :error="error"
      @confirm="confirmHandoff"
      @close="handoff = null"
    />
  </section>
</template>

<style scoped lang="scss">
.quick-prompt-page {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}
.back-link {
  align-self: flex-start;
  margin: var(--space-3) var(--space-4) 0;
}
.quick-prompt-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  flex-wrap: wrap;
  padding: var(--space-1) var(--space-4);
  border-bottom: 1px solid var(--border);
}
.quick-prompt-scroll {
  flex: 1;
  min-height: 10rem;
  overflow-y: auto;
  contain: strict;
  padding: var(--space-4);
}
.quick-prompt-thread {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  max-width: 860px;
  padding: 0;
  margin: 0 auto;
  list-style: none;
}
.prompt-turn {
  display: flex;
  flex-direction: column;
}
.quick-prompt-composer {
  box-sizing: border-box;
  width: 100%;
  max-width: 860px;
  padding: var(--space-3) var(--space-4);
  margin-inline: auto;
  border-top: 1px solid var(--border);
}
.offer-actions,
.composer-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.composer-actions {
  justify-content: flex-end;
  margin-top: var(--space-2);
}
</style>
