<script setup lang="ts">
import { inject, useId, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { FIELD_CONTEXT } from './field-control.ts';
import type { SwitchHandle } from './fields.ts';
import { AppText, useText } from '../../i18n/index.ts';

// A setting that turns on or off at once, in its card. The hint shows under the label, which it does not name:
// it describes the switch. A warning turns the card into the warning box, as the free models switch does when on.
// Listed, it is a line of a list rather than a card, after what the before slot draws, such as the kind of a connector.
// Alone, it draws the switch only, named by its label, which does not show, such as in the header of a card, next to
// what the switch turns on. In a BaseInlineField, the label of the field names it instead, and turns it too. focus() of its
// template ref gives it the focus.
const { label, hint, disabled, isWarning, isListed, isAlone } = defineProps<{
  label: Text | string;
  hint?: Text | string;
  disabled?: boolean;
  isWarning?: boolean;
  isListed?: boolean;
  isAlone?: boolean;
}>();
defineSlots<{ before?(): unknown }>();
const checked = defineModel<boolean>({ required: true });

const render = useText();
const id = useId();
const field = inject(FIELD_CONTEXT, null);
const hintId = `${id}-hint`;
const input = useTemplateRef<HTMLInputElement>('input');

defineExpose({
  focus: () => {
    input.value?.focus();
  },
} satisfies SwitchHandle);
</script>

<template>
  <input
    v-if="isAlone"
    :id="field?.controlId"
    ref="input"
    v-model="checked"
    class="switch"
    type="checkbox"
    role="switch"
    :disabled="disabled"
    :aria-label="field ? undefined : render(label)"
  />
  <div v-else :class="isListed ? 'connector' : ['card', 'switch-row', { 'banner-inline': isWarning }]">
    <slot name="before" />
    <label class="connector-text" :for="id">
      <span class="connector-name"><AppText :text="label" /></span>
      <span v-if="hint !== undefined" :id="hintId" class="muted" aria-hidden="true"><AppText :text="hint" /></span>
    </label>
    <input
      :id="id"
      ref="input"
      v-model="checked"
      class="switch"
      type="checkbox"
      role="switch"
      :disabled="disabled"
      :aria-describedby="hint === undefined ? undefined : hintId"
    />
  </div>
</template>
