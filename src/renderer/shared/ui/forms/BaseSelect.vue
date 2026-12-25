<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import type { SelectHandle, SelectOption, SelectOptionGroup } from './fields.ts';
import { useFieldControl } from './field-control.ts';

defineOptions({ inheritAttrs: false });
// A choice among options, named by its field, or by its label alone, as a select in a toolbar. describedBy adds the
// id of another text that describes it, such as the warning of a model picker. Groups follow the options, each under
// its name, such as the models of each provider. Other attributes reach the select, but cannot replace its id or its
// description, which tie it to its field. focus() of its template ref gives it the focus.
const {
  options,
  groups = [],
  label,
  describedBy,
  isNarrow,
} = defineProps<{
  options: readonly SelectOption<string>[];
  groups?: readonly SelectOptionGroup<string>[];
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
// The name of a group is an attribute: it takes the text in the window language.
const render = useText();
const select = useTemplateRef<HTMLSelectElement>('select');

defineExpose({
  focus: () => {
    select.value?.focus();
  },
} satisfies SelectHandle);
</script>

<template>
  <select
    v-bind="$attrs"
    :id="control.id"
    ref="select"
    v-model="value"
    :class="['select', { 'select-narrow': isNarrow }]"
    :aria-label="ariaLabel"
    :aria-describedby="description"
    :aria-invalid="ariaInvalid"
  >
    <option v-for="option in options" :key="option.value" :value="option.value"><AppText :text="option.label" /></option>
    <optgroup v-for="(group, index) in groups" :key="index" :label="render(group.label)">
      <option v-for="option in group.options" :key="option.value" :value="option.value"><AppText :text="option.label" /></option>
    </optgroup>
  </select>
</template>
