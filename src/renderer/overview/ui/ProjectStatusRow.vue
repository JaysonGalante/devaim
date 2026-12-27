<script setup lang="ts">
import { computed, useId } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseIcon, BaseLinkButton, BasePill } from '#renderer/shared/ui/index.ts';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { describeStatus } from '../domain/describe-status.ts';
import { findPullRequest } from '../domain/live-status.ts';
import type { OverviewRow } from '../domain/overview-row.ts';
import { type StatusPlace, findAction } from '../domain/status-action.ts';

// A project and where it stands. A click anywhere on the row opens the project as the user left it, and its action opens it
// where the user acts. A project that asks for nothing has a link to its pull request instead.
// The tint marks a row that needs the user, in the tone of its pill, which says why.
const { row, isTinted } = defineProps<{ row: OverviewRow; isTinted: boolean }>();
const emit = defineEmits<{ open: [place: StatusPlace | null] }>();

const stateId = useId();
const tone = computed(() => describeStatus(row.status).tone);
const action = computed(() => findAction(row.status));
const pullRequest = computed(() => findPullRequest(row.status));

const nameAction = (label: Text) => text('overview.action.label', { action: label, title: row.project.issue.title });
</script>

<template>
  <li :class="['status-row', `tone-${tone}`, { 'is-tinted': isTinted }]">
    <button
      class="project"
      type="button"
      :title="row.project.issue.title"
      :aria-describedby="stateId"
      :data-item="`${row.project.id} project`"
      :data-row="row.project.id"
      @click="emit('open', null)"
    >
      <span :class="['type-marker', `type-${row.project.type}`]" aria-hidden="true" />
      <span class="project-text">
        <span class="project-title">{{ row.project.issue.title }}</span>
        <span class="note"><AppText :text="row.about" /></span>
      </span>
    </button>
    <span :id="stateId" class="state">
      <BasePill :label="row.words.pill" :tone="tone" />
      <span v-if="row.words.detail" class="note"><AppText :text="row.words.detail" /></span>
    </span>
    <BaseButton
      v-if="action"
      class="action"
      :label="action.label"
      :aria-label="nameAction(action.label)"
      :data-item="`${row.project.id} action`"
      :data-row="row.project.id"
      @click="emit('open', action.place)"
    >
      <template #after><BaseIcon name="arrow-right" /></template>
    </BaseButton>
    <BaseLinkButton
      v-else-if="pullRequest"
      class="action"
      :label="joinTexts([text('overview.action.openPullRequest'), '↗'], ' ')"
      :aria-label="nameAction(text('overview.action.openPullRequest'))"
      :href="pullRequest.url"
      :data-item="`${row.project.id} action`"
      :data-row="row.project.id"
    />
  </li>
</template>

<style scoped lang="scss">
// In a narrow window, where the project stands goes under its title.
.status-row {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-elevated);
}

// Lighter than the grey pills, which would not show on the same color.
.status-row:hover {
  background: color-mix(in srgb, var(--bg-hover) 50%, var(--bg-elevated));
}

.status-row.is-tinted {
  border-color: color-mix(in srgb, var(--tone) 22%, var(--border));
  background: color-mix(in srgb, var(--tone) 7%, var(--bg-elevated));
}

.status-row.is-tinted:hover {
  background: color-mix(in srgb, var(--tone) 11%, var(--bg-elevated));
}

.project {
  display: flex;
  flex: 1 1 240px;
  align-items: center;
  gap: var(--space-2-5);
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

// The whole row is the target of the project. Its action stays over it.
.project::after {
  position: absolute;
  inset: 0;
  content: '';
}

.action {
  position: relative;
}

// The link is as easy to click as the buttons, although the whole row around it opens the project.
a.action {
  display: inline-flex;
  align-items: center;
  min-height: var(--target-size-min);
}

.project-text {
  display: grid;
  gap: var(--space-0-5);
  min-width: 0;
}

.project-title {
  overflow: hidden;
  color: var(--text-strong);
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
}

.state {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--space-2);
}
</style>
