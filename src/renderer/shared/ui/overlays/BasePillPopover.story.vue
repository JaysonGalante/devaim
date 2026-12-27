<script setup lang="ts">
import { reactive } from 'vue';
import BaseInlineField from '../forms/BaseInlineField.vue';
import BaseSelect from '../forms/BaseSelect.vue';
import BasePillPopover from './BasePillPopover.vue';

const EFFORTS = ['Low', 'Medium', 'High'].map((label) => ({ value: label, label }));
const state = reactive({ effort: 'High', hasProblem: false });
</script>

<template>
  <Story title="Overlays/BasePillPopover">
    <Variant title="Playground">
      <BasePillPopover
        icon="sparkle"
        :label="`Claude Opus 5.5 · ${state.effort}`"
        :aria-label="`Agent: Claude Opus 5.5 · ${state.effort}`"
        panel-label="Model and effort of the agent"
        :problem="state.hasProblem ? { raw: 'Claude Opus 5.5 is not available. Pick another model.' } : null"
      >
        <BaseInlineField label="Effort">
          <BaseSelect v-model="state.effort" :options="EFFORTS" />
        </BaseInlineField>
      </BasePillPopover>
      <template #controls>
        <HstCheckbox v-model="state.hasProblem" title="problem" />
      </template>
    </Variant>
  </Story>
</template>
