<script setup lang="ts">
import { markRaw, reactive } from 'vue';
import type { SelectOption, SelectOptionGroup } from './fields.ts';
import BaseSelect from './BaseSelect.vue';

const OPTIONS = markRaw<SelectOption<string>[]>([
  { value: 'system', label: 'Same as the system' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
]);
const GROUPS = markRaw<SelectOptionGroup<string>[]>([
  {
    label: 'Anthropic',
    options: [
      { value: 'claude-opus', label: 'Claude Opus' },
      { value: 'claude-sonnet', label: 'Claude Sonnet' },
    ],
  },
  { label: 'Local', options: [{ value: 'qwen3-coder', label: 'qwen3-coder:30b' }] },
]);
const state = reactive({ theme: 'system', model: 'claude-sonnet', isNarrow: false });
</script>

<template>
  <Story title="Forms/BaseSelect">
    <Variant title="Options">
      <BaseSelect v-model="state.theme" label="Theme" :options="OPTIONS" :is-narrow="state.isNarrow" />
      <template #controls>
        <HstCheckbox v-model="state.isNarrow" title="isNarrow" />
      </template>
    </Variant>
    <Variant title="Groups">
      <BaseSelect v-model="state.model" label="Model" :options="[]" :groups="GROUPS" />
    </Variant>
  </Story>
</template>
