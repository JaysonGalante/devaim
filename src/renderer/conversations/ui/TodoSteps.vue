<script setup lang="ts">
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseIcon } from '#renderer/shared/ui/index.ts';
import type { TodoItem } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// The steps of the work: a bar for each one, and its title under it. A step that is done has a check, and the one of now is in bold.
// Small, they are the bars alone, for the eyes only: what is beside them must say the step.
defineProps<{ steps: readonly TodoItem[]; isWaiting: boolean; isSmall?: boolean }>();

const render = useText();
</script>

<template>
  <span v-if="isSmall" class="small-steps" aria-hidden="true">
    <span
      v-for="(step, index) in steps"
      :key="index"
      class="step-bar"
      :class="{ 'is-done': step.status === 'done', 'is-active': step.status === 'active', 'is-waiting': isWaiting }"
    />
  </span>
  <ol v-else class="todo-steps" :aria-label="render(text('conversations.run.steps'))">
    <li v-for="(step, index) in steps" :key="index" class="todo-step" :aria-current="step.status === 'active' ? 'step' : undefined">
      <span
        class="step-bar"
        :class="{ 'is-done': step.status === 'done', 'is-active': step.status === 'active', 'is-waiting': isWaiting }"
      />
      <span class="step-title" :class="{ 'is-now': step.status === 'active', muted: step.status === 'pending' }">
        <template v-if="step.status === 'done'">
          <BaseIcon class="step-check" name="check" />
          <span class="visually-hidden">{{ render(text('conversations.run.stepDone')) }}</span>
        </template>
        {{ step.title }}
      </span>
    </li>
  </ol>
</template>

<style scoped lang="scss">
.todo-steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: var(--space-2);
  max-height: 160px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.todo-step {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.step-bar {
  height: 3px;
  border-radius: var(--radius-full);
  background: var(--border-strong);
}

.step-bar.is-done {
  background: var(--success);
}

.step-bar.is-active {
  background: var(--text);
}

.step-bar.is-active.is-waiting {
  background: var(--warning);
}

.step-title {
  font-size: var(--font-size-sm);
  overflow-wrap: anywhere;
}

.step-title.is-now {
  color: var(--text-strong);
  font-weight: var(--font-weight-semibold);
}

.step-check {
  width: 12px;
  height: 12px;
  color: var(--success);
  vertical-align: -1px;
}

.small-steps {
  display: inline-flex;
  flex: 0 1 auto;
  gap: var(--space-0-5);
  min-width: 0;
}

.small-steps > .step-bar {
  flex: 0 1 14px;
  width: 14px;
  min-width: 3px;
}
</style>
