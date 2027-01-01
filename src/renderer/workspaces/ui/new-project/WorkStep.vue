<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import {
  BaseCombobox,
  BaseErrorMessage,
  BaseIcon,
  BaseLinkButton,
  BasePill,
  BaseStatusMessage,
  type ComboboxGroup,
  type TextInputHandle,
} from '#renderer/shared/ui/index.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import type { ToldType } from '../../domain/suggested-type.ts';
import type { AssignedNotice, WorkRow } from '../../domain/work-choice.ts';

// The first step of a new project: a field for an address, a number or a title, and the rows that match. choose reports the
// row clicked, and quickStart Ctrl+Enter, or ⌘+Enter on macOS, in the field. Enter submits the form of the dialog.
const { rows, notice, repositoryName } = defineProps<{
  rows: readonly WorkRow[];
  // Null while devaim reads the issues assigned to the user.
  notice: AssignedNotice | null;
  // Why devaim cannot read them, when no source answers.
  assignedError: unknown;
  // The repository that a number alone belongs to.
  repositoryName: string;
  // The row that devaim reads the issue of.
  readingId: string | null;
  error: unknown;
  failures: number;
  isTitleOnly?: boolean;
}>();
const emit = defineEmits<{ choose: [id: string]; quickStart: []; openAccounts: [] }>();
const typed = defineModel<string>('typed', { required: true });
const activeId = defineModel<string>('activeId', { required: true });

const TYPE_LABELS: Readonly<Record<ToldType, Text>> = {
  bug: text('projects.newProject.bugPill'),
  feature: text('projects.newProject.featurePill'),
};

const field = useTemplateRef<TextInputHandle>('field');

const groups = computed((): ReadonlyArray<ComboboxGroup<WorkRow>> => {
  const issues = rows.filter(({ kind }) => kind !== 'title');
  // The issue that the user names may not be one of theirs.
  const isNamed = issues.some(({ kind }) => kind === 'reference');
  return [
    { id: 'issues', label: text(isNamed ? 'projects.newProject.issuesAndCards' : 'projects.newProject.assignedToYou'), options: issues },
    { id: 'title', label: text('projects.newProject.startFromScratch'), options: rows.filter(({ kind }) => kind === 'title') },
  ].filter(({ options }) => options.length > 0);
});

function describeReference({ reference }: Extract<WorkRow, { kind: 'reference' }>): Text {
  if (reference === null) return text('projects.newProject.openLink');
  if (reference.source === 'trello') return text('projects.newProject.openCard');
  return text('projects.newProject.openIssue', { reference: rawText(`${reference.repo ?? ''}#${String(reference.number)}`) });
}

function startQuickly(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.isComposing || event.repeat) return;
  event.preventDefault();
  emit('quickStart');
}

onMounted(() => {
  field.value?.focus();
});
</script>

<template>
  <BaseCombobox
    ref="field"
    v-model="typed"
    v-model:active-id="activeId"
    :label="text(isTitleOnly ? 'quickPrompts.projectTitle' : 'projects.newProject.workField')"
    :placeholder="text(isTitleOnly ? 'quickPrompts.projectTitle' : 'projects.newProject.workPlaceholder')"
    icon="plus"
    :groups="groups"
    :error="error"
    :announcement="failures"
    autofocus
    @keydown="startQuickly"
    @choose="emit('choose', $event)"
  >
    <template v-if="!isTitleOnly" #notice>
      <div class="assigned-hint">
        <BaseStatusMessage is-small :message="notice ? notice.hint : assignedError ? null : text('projects.newProject.loadingAssigned')" />
        <BaseLinkButton
          v-if="notice?.isConnectable"
          :label="text('projects.newProject.openAccountsSettings')"
          @click="emit('openAccounts')"
        />
      </div>
      <BaseErrorMessage v-for="(failure, index) in notice?.failures" :key="index" :error="failure" />
      <BaseErrorMessage :error="assignedError" />
    </template>
    <template #option="{ option: row }">
      <div class="work-row">
        <span v-if="row.kind === 'assigned'" :class="['type-marker', row.suggestedType && `type-${row.suggestedType}`]"></span>
        <BaseIcon v-else :name="row.kind === 'title' ? 'plus' : 'arrow-right'" />
        <span class="work-text">
          <template v-if="row.kind === 'assigned'">
            <span class="work-title">{{ row.item.title }}</span
            >{{ ' ' }}
            <span class="work-origin">{{ row.origin }}</span>
          </template>
          <template v-else-if="row.kind === 'reference'">
            <span class="work-title"><AppText :text="describeReference(row)" /></span>{{ ' ' }}
            <span v-if="row.reference?.source === 'github' && row.reference.repo === null" class="work-origin">
              <AppText :text="text('projects.newProject.fromRepository', { repository: rawText(repositoryName) })" />
            </span>
          </template>
          <template v-else>
            <span class="work-title">
              <AppText :text="text(row.title ? 'projects.newProject.titleRow' : 'projects.newProject.emptyTitleRow')" /> </span
            >{{ ' ' }}
            <span v-if="row.title" class="work-origin">{{ row.title }}</span>
          </template> </span
        >{{ ' ' }}
        <span v-if="row.id === readingId" class="work-origin"><AppText :text="text('projects.newProject.loadingWork')" /></span>
        <BasePill
          v-else-if="row.kind === 'assigned' && row.suggestedType"
          :label="TYPE_LABELS[row.suggestedType]"
          :class="['type-pill', `type-${row.suggestedType}`]"
        />
      </div>
    </template>
  </BaseCombobox>
</template>

<style scoped lang="scss">
.work-row {
  display: flex;
  align-items: center;
  gap: var(--space-2-5);
  padding: var(--space-1-5) var(--space-3);
}

// As wide as the icon of the other rows.
.type-marker {
  margin: 0 var(--space-1);
}

.work-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.work-title,
.work-origin {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.work-origin {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
}

.type-pill {
  background: color-mix(in srgb, var(--type-color) 18%, transparent);
  color: color-mix(in srgb, var(--type-color) 60%, var(--text-strong));
}

.assigned-hint {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-1-5);
  font-size: var(--font-size-sm);
}
</style>
