<script setup lang="ts">
import { BaseIcon } from '#renderer/shared/ui/index.ts';

// The mark of the agent, which signs what it says. Its ring turns while the agent works.
defineProps<{ isTurning?: boolean }>();
</script>

<template>
  <span class="agent-mark">
    <BaseIcon class="mark-ring" :class="{ 'is-ring-turning': isTurning }" name="agent-ring" />
    <BaseIcon class="mark-prompt" name="agent-prompt" />
  </span>
</template>

<style scoped lang="scss">
.agent-mark {
  display: inline-grid;
  flex: none;
}

.agent-mark > * {
  grid-area: 1 / 1;
}

.mark-ring {
  color: var(--accent);
}

// With reduced motion, the words beside the mark say that the agent works.
.is-ring-turning {
  animation: ring-turn calc(4 * var(--duration-turn)) linear infinite;
}

@keyframes ring-turn {
  to {
    transform: rotate(1turn);
  }
}
</style>
