<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';
import { useFieldControl } from './field-control.ts';

defineOptions({ inheritAttrs: false });
// A text over several lines, such as a prompt, named by its field. rows and the other attributes reach the textarea,
// but cannot replace its id or its description, which tie it to its field.
const { placeholder, label, describedBy } = defineProps<{ placeholder?: Text | string; label?: Text | string; describedBy?: string }>();
const value = defineModel<string>({ required: true });

const render = useText();
const control = useFieldControl(
  'BaseTextarea',
  () => label,
  () => describedBy,
);
const { ariaLabel, describedBy: description, ariaInvalid } = control;
</script>

<template>
  <textarea
    v-bind="$attrs"
    :id="control.id"
    v-model="value"
    class="input textarea"
    :placeholder="placeholder === undefined ? undefined : render(placeholder)"
    :aria-label="ariaLabel"
    :aria-describedby="description"
    :aria-invalid="ariaInvalid"
  ></textarea>
</template>
