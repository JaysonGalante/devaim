<script setup lang="ts">
import { useText } from '#renderer/shared/i18n/index.ts';
import type { UserMessage } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// A message of the user, on the side of the window that is theirs.
defineProps<{ message: UserMessage }>();

const render = useText();
</script>

<template>
  <article class="user-message" :aria-label="render(text('conversations.tab.you'))">
    <p class="user-text">{{ message.text }}</p>
    <slot />
  </article>
</template>

<style scoped lang="scss">
.user-message {
  align-self: flex-end;
  max-width: 85%;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-elevated);
}

.user-text {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
