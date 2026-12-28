<script setup lang="ts">
import { BaseIcon } from '#renderer/shared/ui/index.ts';

// The mark of the agent, which signs what it says: the logo of devaim. While the agent works, its ring fades, and an arc turns on it.
defineProps<{ isTurning?: boolean }>();
</script>

<template>
  <span class="agent-mark">
    <BaseIcon class="mark-ring" :class="{ 'is-faint': isTurning }" name="agent-ring" />
    <BaseIcon v-if="isTurning" class="mark-arc" name="agent-arc" />
    <BaseIcon name="agent-prompt" />
    <BaseIcon class="mark-dot" name="agent-dot" />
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

.mark-ring,
.mark-arc,
.mark-dot {
  color: var(--accent);
}

.mark-ring.is-faint {
  opacity: 0.3;
}

// With reduced motion, the words beside the mark say that the agent works.
.mark-arc {
  animation: arc-turn calc(2 * var(--duration-turn)) linear infinite;
}

@keyframes arc-turn {
  to {
    transform: rotate(1turn);
  }
}
</style>
