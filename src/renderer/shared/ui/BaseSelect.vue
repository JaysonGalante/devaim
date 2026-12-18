<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../i18n/index.ts';
import type { SelectOption } from './fields.ts';
import { useFieldControl } from './field-control.ts';

defineOptions({ inheritAttrs: false });
// A choice among options, named by its field, or by its label alone, as a select in a toolbar. describedBy adds the
// id of another text that describes it, such as the warning of a model picker. Other attributes reach the select, but
// cannot replace its id or its description, which tie it to its field.
const { options, label, describedBy, isNarrow } = defineProps<{
  options: readonly SelectOption<string>[];
  label?: Text | string;
  describedBy?: string;
  isNarrow?: boolean;
}>();
const value = defineModel<string>({ required: true });

const control = useFieldControl(
  'BaseSelect',
  () => label,
  () => describedBy,
);
const { ariaLabel, describedBy: description, ariaInvalid } = control;
</script>

<template>
  <select
    v-bind="$attrs"
    :id="control.id"
    v-model="value"
    :class="['select', { 'select-narrow': isNarrow }]"
    :aria-label="ariaLabel"
    :aria-describedby="description"
    :aria-invalid="ariaInvalid"
  >
    <option v-for="option in options" :key="option.value" :value="option.value"><AppText :text="option.label" /></option>
  </select>
</template>
