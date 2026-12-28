<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';
import { useFieldControl } from './field-control.ts';
import type { TextareaHandle } from './fields.ts';

defineOptions({ inheritAttrs: false });
// A text over several lines, such as a prompt, named by its field. rows and the other attributes reach the textarea,
// but cannot replace its id or its description, which tie it to its field. A growing one takes the height of its text, up to
// a part of the window, such as the message for the agent.
const { placeholder, label, describedBy, isGrowing } = defineProps<{
  placeholder?: Text | string;
  label?: Text | string;
  describedBy?: string;
  isGrowing?: boolean;
}>();
const value = defineModel<string>({ required: true });

const render = useText();
const textarea = useTemplateRef<HTMLTextAreaElement>('textarea');
const control = useFieldControl(
  'BaseTextarea',
  () => label,
  () => describedBy,
);
const { ariaLabel, describedBy: description, ariaInvalid } = control;

defineExpose({
  focus: () => {
    textarea.value?.focus();
  },
  readCaret: () => textarea.value?.selectionStart ?? 0,
  moveCaret: (position) => {
    textarea.value?.setSelectionRange(position, position);
  },
} satisfies TextareaHandle);
</script>

<template>
  <textarea
    v-bind="$attrs"
    :id="control.id"
    ref="textarea"
    v-model="value"
    class="input textarea"
    :class="{ 'textarea-growing': isGrowing }"
    :placeholder="placeholder === undefined ? undefined : render(placeholder)"
    :aria-label="ariaLabel"
    :aria-describedby="description"
    :aria-invalid="ariaInvalid"
  ></textarea>
</template>
