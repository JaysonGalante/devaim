<script setup lang="ts">
import { computed } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseDisclosure } from '#renderer/shared/ui/index.ts';
import type { Text } from '#shared/i18n/text.ts';

// The place of a file that a tool changed: its line, a link beside it, and its diff. The diff shows under the line, in a card, or
// unfolds from it. A change without a diff is a line alone.
const { label, hasDiff, isFolded } = defineProps<{ label: Text; hasDiff: boolean; isFolded: boolean }>();
const slots = defineSlots<{ line(): unknown; link?(): unknown; diff(): unknown }>();

const render = useText();
const isCard = computed(() => hasDiff && !isFolded);
</script>

<template>
  <div class="edited-file" :class="{ 'is-card': isCard }" role="group" :aria-label="render(label)">
    <BaseDisclosure v-if="hasDiff && isFolded" class="edit-disclosure">
      <template #summary><slot name="line" /></template>
      <div class="unfolded-diff"><slot name="diff" /></div>
    </BaseDisclosure>
    <p v-else class="edit-line"><slot name="line" /></p>
    <div v-if="slots.link" class="edit-link"><slot name="link" /></div>
    <div v-if="isCard" class="card-diff"><slot name="diff" /></div>
  </div>
</template>

<style scoped lang="scss">
// The link is beside the line of the file, and what unfolds is as wide as both.
.edited-file {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: var(--space-3);
}

.is-card {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-elevated);
}

.is-card > .edit-line {
  padding: var(--space-1-5) 0 var(--space-1-5) var(--space-3);
}

.is-card > .edit-link {
  align-self: center;
  margin-right: var(--space-3);
}

.edit-disclosure {
  display: grid;
  grid-row: 1;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
}

.edit-disclosure::details-content {
  grid-column: 1 / -1;
}

.edit-line {
  display: flex;
  align-items: center;
  gap: var(--space-1-5);
  min-width: 0;
  min-height: var(--target-size-min);
  margin: 0;
}

.edit-link {
  display: flex;
  grid-row: 1;
  grid-column: 2;
  align-items: center;
  align-self: start;
  min-height: var(--target-size-min);
}

.card-diff {
  grid-column: 1 / -1;
  border-top: 1px solid var(--border);
}

.unfolded-diff {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}

// The name of the file keeps its place in a narrow panel: the link goes under it.
@container (max-width: 480px) {
  .edited-file > .edit-link {
    grid-row: 2;
    grid-column: 1 / -1;
  }

  .is-card > .edit-link {
    margin: 0 var(--space-3) var(--space-1);
  }
}
</style>
