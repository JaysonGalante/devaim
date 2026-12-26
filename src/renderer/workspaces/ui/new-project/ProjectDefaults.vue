<script setup lang="ts">
import { computed, nextTick, onMounted, shallowRef, useId, useTemplateRef, watch } from 'vue';
import {
  BaseDisclosurePill,
  BaseField,
  BaseHint,
  BaseLinkButton,
  BaseSelect,
  BaseTextInput,
  type SelectOption,
} from '#renderer/shared/ui/index.ts';
import type { Repository } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type Text, isText, rawText, text } from '#shared/i18n/text.ts';

// Where and how a new project runs, on one line of pills: its repository, its branch, its agent, and the folder of the
// sidebar when the user has folders. A pill opens the panel that changes its value, under the line, and closes the others.
// A panel that needs the user opens by itself, and stays open next to the one they open. The modelPicker slot draws the
// model and the effort.
const { repository, repositoryName, branchError, unmatchedGithubRepo, agentLabel, agentWarning, folderOptions } = defineProps<{
  repositoryOptions: ReadonlyArray<SelectOption<string>>;
  repository: Repository;
  repositoryName: string;
  // Why the project cannot use the branch: a text, or the error of devaim that suggests none.
  branchError: unknown;
  // The repository of the issue on GitHub, when no repository of the settings is a copy of it.
  unmatchedGithubRepo: string | null;
  agentLabel: Text;
  // Why the model cannot run.
  agentWarning: Text | null;
  folderOptions: ReadonlyArray<SelectOption<string>>;
}>();
const emit = defineEmits<{ openRepositories: [] }>();
defineSlots<{ modelPicker(): unknown }>();
const repositoryId = defineModel<string>('repositoryId', { required: true });
const branch = defineModel<string>('branch', { required: true });
const folderId = defineModel<string>('folderId', { required: true });

const PANELS = ['repository', 'branch', 'agent', 'more'] as const;
type Panel = (typeof PANELS)[number];

const id = useId();
const root = useTemplateRef<HTMLDivElement>('root');

const problems = computed(
  (): Readonly<Partial<Record<Panel, Text | null>>> => ({
    repository: unmatchedGithubRepo === null ? null : text('projects.newProject.unmatchedRepoHint', { repo: rawText(unmatchedGithubRepo) }),
    branch: isText(branchError) ? branchError : branchError ? describeError(branchError) : null,
    agent: agentWarning,
  }),
);
const listProblems = () => PANELS.filter((panel) => problems.value[panel]);
const openPanels = shallowRef<ReadonlySet<Panel>>(new Set(listProblems()));
const folderName = computed(() => folderOptions.find(({ value }) => value !== '' && value === folderId.value)?.label ?? null);

watch(listProblems, (current, previous) => {
  openPanels.value = new Set([...openPanels.value, ...current.filter((panel) => !previous.includes(panel))]);
});

const toPanelId = (panel: Panel) => `${id}-${panel}`;
const isOpen = (panel: Panel) => openPanels.value.has(panel);

async function focusPanel(panel: Panel): Promise<void> {
  await nextTick();
  root.value?.querySelector<HTMLElement>(`#${CSS.escape(toPanelId(panel))} :is(input, select)`)?.focus();
}

function toggle(panel: Panel): void {
  if (isOpen(panel)) {
    openPanels.value = new Set([...openPanels.value].filter((open) => open !== panel));
    return;
  }
  openPanels.value = new Set([panel, ...listProblems().filter(isOpen)]);
  void focusPanel(panel);
}

// Nothing can be created until the branch is right: the user starts there.
onMounted(() => {
  if (problems.value.branch) void focusPanel('branch');
});
</script>

<template>
  <div ref="root" class="project-defaults">
    <div class="default-pills">
      <BaseDisclosurePill
        icon="folder"
        :label="repositoryName"
        :aria-label="text('projects.newProject.repositoryPill', { repository: rawText(repositoryName) })"
        :panel-id="toPanelId('repository')"
        :is-open="isOpen('repository')"
        :problem="problems.repository"
        @click="toggle('repository')"
      />
      <BaseDisclosurePill
        class="branch-pill mono"
        icon="branch"
        :label="branch.trim() || text('projects.newProject.branch')"
        :aria-label="branch.trim() ? text('projects.newProject.branchPill', { branch: rawText(branch.trim()) }) : undefined"
        :panel-id="toPanelId('branch')"
        :is-open="isOpen('branch')"
        :problem="problems.branch"
        @click="toggle('branch')"
      />
      <BaseDisclosurePill
        icon="sparkle"
        :label="agentLabel"
        :aria-label="text('projects.newProject.agentPill', { agent: agentLabel })"
        :panel-id="toPanelId('agent')"
        :is-open="isOpen('agent')"
        :problem="problems.agent"
        @click="toggle('agent')"
      />
      <BaseDisclosurePill
        v-if="folderOptions.length > 0"
        is-quiet
        :label="folderName === null ? text('projects.newProject.more') : text('projects.newProject.moreInFolder', { folder: folderName })"
        :panel-id="toPanelId('more')"
        :is-open="isOpen('more')"
        @click="toggle('more')"
      />
    </div>
    <div v-if="isOpen('repository')" :id="toPanelId('repository')" class="default-panel">
      <BaseField :label="text('common.repository')">
        <BaseSelect
          v-model="repositoryId"
          :options="repositoryOptions"
          :described-by="problems.repository ? `${id}-unmatched` : undefined"
        />
      </BaseField>
      <BaseHint v-if="problems.repository" :id="`${id}-unmatched`" :message="problems.repository">
        <BaseLinkButton :label="text('projects.newProject.openRepositoriesSettings')" @click="emit('openRepositories')" />
      </BaseHint>
    </div>
    <div v-if="isOpen('branch')" :id="toPanelId('branch')" class="default-panel">
      <BaseField
        :label="text('projects.newProject.branch')"
        :hint="text('projects.newProject.branchHint', { base: repository.baseBranch, folder: repository.worktreeDir })"
        :error="branchError"
        is-error-polite
      >
        <BaseTextInput v-model="branch" class="mono" autocomplete="off" spellcheck="false" />
      </BaseField>
    </div>
    <div v-if="isOpen('agent')" :id="toPanelId('agent')" class="default-panel">
      <slot name="modelPicker" />
      <BaseHint :message="text('projects.newProject.defaultModelWarning')" />
    </div>
    <div v-if="isOpen('more')" :id="toPanelId('more')" class="default-panel">
      <BaseField :label="text('common.folder')">
        <BaseSelect v-model="folderId" :options="folderOptions" />
      </BaseField>
    </div>
  </div>
</template>

<style scoped lang="scss">
.project-defaults {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

// On one line: the name of the branch, the longest, gives its room to the others.
.default-pills {
  display: flex;
  gap: var(--space-2);
}

.default-pills > * {
  flex: 0 0 auto;
  max-width: 190px;
}

.default-pills > .branch-pill {
  flex-shrink: 1;
  max-width: none;
}

.default-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg);
}
</style>
