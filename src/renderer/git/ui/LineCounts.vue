<script setup lang="ts">
import { useText } from '#renderer/shared/i18n/index.ts';
import type { LineCount } from '#shared/contract';
import { describeLineCount, hasLines } from '../domain/changes-views.ts';

// How many lines a change adds and removes, such as "+18 −1". It draws nothing for a change without a line, such as a rename.
const { lines } = defineProps<{ lines: LineCount }>();

const render = useText();
</script>

<template>
  <span v-if="hasLines(lines)" class="line-counts" role="img" :aria-label="render(describeLineCount(lines))">
    <span v-if="lines.added > 0" class="is-added">+{{ lines.added }}</span>
    <span v-if="lines.removed > 0" class="is-removed">−{{ lines.removed }}</span>
  </span>
</template>

<style scoped lang="scss">
.line-counts {
  display: inline-flex;
  flex: none;
  gap: var(--space-1);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
}

.is-added {
  color: var(--success);
}

.is-removed {
  color: var(--danger);
}
</style>
