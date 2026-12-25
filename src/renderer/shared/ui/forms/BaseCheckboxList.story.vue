<script setup lang="ts">
import { markRaw, ref } from 'vue';
import type { CheckboxOption } from './fields.ts';
import BaseCheckboxList from './BaseCheckboxList.vue';
import BasePill from '../messages/BasePill.vue';

const OPTIONS = markRaw<CheckboxOption<string>[]>([
  { value: 'investigate-bug', label: 'investigate-bug', hint: 'Finds the cause of a bug, from its issue.' },
  { value: 'functional-review', label: 'functional-review', hint: 'Tests a pull request as a user would.' },
  { value: 'fresh-review', label: 'fresh-review', hint: 'Reviews a diff with no context.' },
]);
const checked = ref<readonly string[]>(['investigate-bug']);
</script>

<template>
  <Story title="Forms/BaseCheckboxList">
    <Variant title="With what follows each option">
      <BaseCheckboxList v-model="checked" :options="OPTIONS">
        <template #after="{ option }">
          <BasePill :label="option.value === 'investigate-bug' ? 'Built-in' : 'Repository'" />
        </template>
      </BaseCheckboxList>
    </Variant>
  </Story>
</template>
