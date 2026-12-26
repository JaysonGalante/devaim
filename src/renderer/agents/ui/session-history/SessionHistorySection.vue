<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { AppText, formatRelativeTime, useLanguage, useText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage, BaseRefreshButton, BaseSectionHeader, BaseTextInput } from '#renderer/shared/ui/index.ts';
import type { SessionSummary } from '#shared/contract';
import { filterByQuery } from '#shared/filter-by-query.ts';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { describeSessionTitle } from '../../domain/session-history.ts';

// Settings → History: the OpenCode sessions, newest first, found by a search over their title, their project and their
// folder, each with when it was updated and a Delete button. Why the last deletion failed shows above the sessions; a
// read that failed shows in their place.
const { sessions, isReading, readError, readAt, deleteError } = defineProps<{
  sessions: readonly SessionSummary[] | undefined;
  isReading: boolean;
  readError: Error | null;
  readAt: number;
  deleteError: Error | null;
}>();
const emit = defineEmits<{ refresh: []; delete: [session: SessionSummary] }>();

const query = ref('');
const render = useText();
const language = useLanguage();
// "2 hours ago" counts from when the sessions were last read or searched, as the old section drew them: a read that
// gives the same sessions draws the times again.
const drawnAt = ref(Date.now());
watch([() => readAt, query], () => {
  drawnAt.value = Date.now();
});
const shownSessions = computed(
  () =>
    sessions &&
    filterByQuery(sessions, query.value, (session) =>
      render(joinTexts([describeSessionTitle(session), session.projectTitle ?? '', session.directory], ' ')),
    ),
);

// Where the session ran: the project whose worktree it ran in, or else its folder.
function describePlace(session: SessionSummary): Text | string {
  return session.projectTitle ? text('settings.history.project', { title: session.projectTitle }) : session.directory;
}
</script>

<template>
  <div class="settings-section">
    <BaseSectionHeader :title="text('settings.history.title')">
      <BaseRefreshButton :read-at="readAt" :is-reading="isReading" @click="emit('refresh')" />
    </BaseSectionHeader>
    <p class="muted"><AppText :text="text('settings.history.description')" /></p>
    <BaseTextInput v-model="query" type="search" :placeholder="text('settings.history.search')" :label="text('settings.history.search')" />
    <BaseErrorMessage :error="deleteError" />
    <div class="history-list">
      <BaseErrorMessage v-if="readError !== null" :error="readError" />
      <p v-else-if="shownSessions === undefined" class="muted"><AppText :text="text('settings.history.loading')" /></p>
      <p v-else-if="shownSessions.length === 0" class="muted"><AppText :text="text('settings.history.empty')" /></p>
      <template v-else>
        <div v-for="session in shownSessions" :key="session.id" class="history-row">
          <div class="history-text">
            <span class="connector-name"><AppText :text="describeSessionTitle(session)" /></span>
            <span class="muted"><AppText :text="describePlace(session)" /></span>
          </div>
          <span class="muted"><AppText :text="formatRelativeTime(session.updatedAt, language, drawnAt)" /></span>
          <BaseButton :label="text('common.delete')" variant="danger-quiet" @click="emit('delete', session)" />
        </div>
      </template>
    </div>
  </div>
</template>
