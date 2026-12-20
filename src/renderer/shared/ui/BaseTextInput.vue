<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../i18n/index.ts';
import { useFieldControl } from './field-control.ts';
import type { TextInputHandle } from './fields.ts';

defineOptions({ inheritAttrs: false });
// A one-line text field, named by its field, or by its label alone, as a search field. describedBy adds the id of
// another text that describes it. Other attributes, such as autocomplete or required, reach the input, but cannot
// replace its id or its description, which tie it to its field. focus() of its template ref gives it the focus.
const {
  type = 'text',
  placeholder,
  label,
  describedBy,
  isNarrow,
} = defineProps<{
  type?: 'text' | 'password' | 'url' | 'search' | 'time' | 'datetime-local' | 'email';
  placeholder?: Text | string;
  label?: Text | string;
  describedBy?: string;
  isNarrow?: boolean;
}>();
const value = defineModel<string>({ required: true });

const render = useText();
const control = useFieldControl(
  'BaseTextInput',
  () => label,
  () => describedBy,
);
const { ariaLabel, describedBy: description, ariaInvalid } = control;
const input = useTemplateRef<HTMLInputElement>('input');

defineExpose({
  focus: () => {
    input.value?.focus();
  },
} satisfies TextInputHandle);
</script>

<template>
  <input
    v-bind="$attrs"
    :id="control.id"
    ref="input"
    v-model="value"
    :class="['input', { 'input-narrow': isNarrow }]"
    :type="type"
    :placeholder="placeholder === undefined ? undefined : render(placeholder)"
    :aria-label="ariaLabel"
    :aria-describedby="description"
    :aria-invalid="ariaInvalid"
  />
</template>
