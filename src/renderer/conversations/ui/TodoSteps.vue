<script setup lang="ts">
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseIcon } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { RunStep } from '../domain/run.ts';

// The steps of the work: a bar for each one, and its title under it. A step that is done has a check, and the one of now is in bold:
// there is none while the agent rests.
// Small, they are the bars alone, for the eyes only: what is beside them must say the step.
const { steps, label, activity } = defineProps<{
  steps: readonly RunStep[];
  label: Text;
  activity: 'working' | 'waiting' | 'resting';
  isSmall?: boolean;
}>();

const render = useText();
const isNow = ({ status }: RunStep) => status === 'active' && activity !== 'resting';
</script>

<template>
  <span v-if="isSmall" class="small-steps" aria-hidden="true">
    <span
      v-for="(step, index) in steps"
      :key="step.id ?? index"
      class="step-bar"
      :class="{ 'is-done': step.status === 'done', 'is-active': isNow(step), 'is-waiting': activity === 'waiting' }"
    />
  </span>
  <ol v-else class="todo-steps" :aria-label="render(label)">
    <li v-for="(step, index) in steps" :key="step.id ?? index" class="todo-step" :aria-current="isNow(step) ? 'step' : undefined">
      <span
        class="step-bar"
        :class="{ 'is-done': step.status === 'done', 'is-active': isNow(step), 'is-waiting': activity === 'waiting' }"
      />
      <span class="step-title" :class="{ 'is-now': isNow(step), muted: step.status !== 'done' && !isNow(step) }">
        <template v-if="step.status === 'done'">
          <BaseIcon class="step-check" name="check" />
          <span class="visually-hidden">{{ render(text('conversations.run.stepDone')) }}</span>
        </template>
        {{ render(step.title) }}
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
