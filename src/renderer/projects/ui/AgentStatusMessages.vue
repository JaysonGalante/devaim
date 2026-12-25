<script setup lang="ts">
import { BaseErrorMessage, BaseStatusMessage } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';

// What a dashboard says above the last status that useAgentStatus() read: why the last read failed, or that the agent is
// writing the file.
const { error, failures, isBeingWritten } = defineProps<{ error: unknown; failures: number; isBeingWritten: boolean }>();
</script>

<template>
  <BaseErrorMessage :key="failures" :error="error" />
  <BaseStatusMessage
    class="dashboard-note"
    :message="isBeingWritten ? text('projects.agentStatus.beingWritten') : null"
    :is-visually-hidden="!isBeingWritten"
  />
</template>
