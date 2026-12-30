<script setup lang="ts">
import { useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// A checkbox and its label on one line, described by the hint under them.
const { label, hint, disabled, keepFocusWhenDisabled } = defineProps<{
  label: Text | string;
  hint?: Text | string;
  disabled?: boolean;
  // A temporary disablement may need to leave this checkbox in the keyboard order.
  keepFocusWhenDisabled?: boolean;
}>();
const checked = defineModel<boolean>({ required: true });

const id = useId();
const hintId = `${id}-hint`;

function keepModelState(event: Event): void {
  const input = event.currentTarget;
  if (!(input instanceof HTMLInputElement)) return;
  // The caller may need to finish a check before accepting the new value.
  input.checked = checked.value;
}
</script>

<template>
  <div class="field">
    <label class="checkbox-option" :for="id">
      <input
        :id="id"
        v-model="checked"
        type="checkbox"
        :disabled="disabled && !keepFocusWhenDisabled"
        :aria-disabled="disabled && keepFocusWhenDisabled ? true : undefined"
        :aria-describedby="hint === undefined ? undefined : hintId"
        @click="disabled && $event.preventDefault()"
        @change="keepModelState"
      />
      <AppText :text="label" />
    </label>
    <p v-if="hint !== undefined" :id="hintId" class="field-hint"><AppText :text="hint" /></p>
  </div>
</template>
