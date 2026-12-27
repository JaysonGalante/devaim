<script setup lang="ts">
import { computed, shallowRef, useId, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import {
  BaseAsyncContent,
  BaseBanner,
  BaseButton,
  BaseEmptyState,
  BaseRefreshButton,
  BaseSegmentedControl,
  BaseViewHeader,
  useKeptFocus,
} from '#renderer/shared/ui/index.ts';
import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { StatusGroup } from '../domain/live-status.ts';
import type { OverviewRow } from '../domain/overview-row.ts';
import type { StatusPlace } from '../domain/status-action.ts';
import { type TypeFilter, listGroups } from '../domain/status-groups.ts';
import ProjectStatusRow from './ProjectStatusRow.vue';

// The projects in three groups: those that need the attention of the user, those whose agent works, and the others. The rows
// move by themselves as the projects change, and the keyboard focus goes with its row. The filter lasts as long as the window.
const { rows, githubError } = defineProps<{
  // Undefined until read once.
  rows: readonly OverviewRow[] | undefined;
  // Why the pull requests could not be read the last time.
  githubError: unknown;
  readAt: number;
  isReading: boolean;
}>();
const emit = defineEmits<{ open: [projectId: string, place: StatusPlace | null]; refresh: []; createProject: [] }>();

const FILTERS = [
  { value: 'all', label: text('overview.filter.all') },
  { value: 'bug', label: text('overview.filter.bug') },
  { value: 'dri', label: text('overview.filter.dri') },
  { value: 'feature', label: text('overview.filter.feature') },
  { value: 'free', label: text('overview.filter.free') },
] as const;
const TITLES: Record<StatusGroup, Text> = {
  attention: text('overview.group.attention'),
  working: text('overview.group.working'),
  ready: text('overview.group.ready'),
};

const id = useId();
const list = useTemplateRef<HTMLElement>('list');
const filter = shallowRef<TypeFilter>('all');
const groups = computed(() => listGroups(rows ?? [], filter.value));
const description = computed(() => {
  if (!rows || rows.length === 0) return undefined;
  return rows.length === 1 ? text('overview.screen.descriptionOne') : text('overview.screen.description', { count: rows.length });
});
const githubWarning = computed(() =>
  githubError === null ? null : text('overview.screen.githubUnread', { reason: describeError(githubError) }),
);

useKeptFocus(list);
</script>

<template>
  <section class="overview" :aria-labelledby="`${id}-title`">
    <BaseViewHeader :title="text('overview.screen.title')" :title-id="`${id}-title`" :description="description">
      <template #actions>
        <BaseSegmentedControl v-model="filter" :label="text('overview.filter.label')" :options="FILTERS" />
        <BaseRefreshButton :read-at="readAt" :is-reading="isReading" @click="emit('refresh')" />
        <BaseButton :label="text('common.newProject')" variant="primary" @click="emit('createProject')" />
      </template>
    </BaseViewHeader>
    <div ref="list" class="content" tabindex="-1">
      <BaseBanner :message="githubWarning" tone="warning" />
      <BaseAsyncContent :is-loading="rows === undefined">
        <BaseEmptyState v-if="rows?.length === 0" :message="text('projects.sidebar.empty')" />
        <BaseEmptyState v-else-if="groups.length === 0" :message="text('overview.filter.empty')" />
        <section v-for="group in groups" :key="group.id" :class="['group', `group-${group.id}`]" :aria-labelledby="`${id}-${group.id}`">
          <h2 :id="`${id}-${group.id}`" class="group-title">
            <AppText :text="TITLES[group.id]" /> <span class="group-count">{{ group.items.length }}</span>
          </h2>
          <ul class="rows">
            <ProjectStatusRow
              v-for="row in group.items"
              :key="row.project.id"
              :row="row"
              :is-tinted="group.id === 'attention'"
              @open="emit('open', row.project.id, $event)"
            />
          </ul>
        </section>
      </BaseAsyncContent>
    </div>
  </section>
</template>

<style scoped lang="scss">
.overview {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.content {
  display: grid;
  flex: 1;
  align-content: start;
  gap: var(--space-5);
  min-height: 0;
  padding: var(--space-5) var(--space-6) var(--space-8);
  overflow-y: auto;
}

.content:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}

.group + .group {
  margin-top: var(--space-6);
}

.group-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2-5);
  color: var(--text-muted);
  font-size: var(--font-size-xs);
  letter-spacing: var(--letter-spacing-caps);
  text-transform: uppercase;
}

.group-title::before {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-full);
  background: var(--group-color, var(--text-muted));
  content: '';
}

.group-attention {
  --group-color: var(--warning);
}

.group-working {
  --group-color: var(--success);
}

.group-count {
  font-weight: var(--font-weight-regular);
}

.rows {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

// The projects that ask for nothing are cards, side by side where the window is wide enough.
.group-ready .rows {
  grid-template-columns: repeat(auto-fill, minmax(min(380px, 100%), 1fr));
}
</style>
