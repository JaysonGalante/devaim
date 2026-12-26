<script setup lang="ts">
import { useSessionHistory } from '../../application/use-session-history.ts';
import SessionHistorySection from './SessionHistorySection.vue';

// Settings → History, on the sessions OpenCode kept for the repository. The settings view marks them stale each time
// it shows the section: nothing tells devaim when OpenCode changes a session.
const { sessions, isReading, readError, readAt, deleteError, refresh, deleteSession } = useSessionHistory();
</script>

<template>
  <SessionHistorySection
    :sessions="sessions"
    :is-reading="isReading"
    :read-error="readError"
    :read-at="readAt"
    :delete-error="deleteError"
    @refresh="refresh"
    @delete="deleteSession"
  />
</template>
