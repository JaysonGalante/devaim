<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import AgentMark from './AgentMark.vue';

// What opens the conversation: what the project is about, and where the agent works.
defineProps<{ target: Text | string; branch: string }>();
</script>

<template>
  <header class="start-banner">
    <AgentMark class="start-mark" />
    <div class="start-words">
      <p class="start-title"><AppText :text="text('conversations.start.title', { target })" /></p>
      <p class="muted"><AppText :text="text('conversations.start.branch', { branch })" /></p>
    </div>
  </header>
</template>

<style scoped lang="scss">
.start-banner {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--accent-soft);
}

.start-words {
  min-width: 0;
  overflow-wrap: anywhere;
}

.start-words > p {
  margin: 0;
}

.start-title {
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
}
</style>
