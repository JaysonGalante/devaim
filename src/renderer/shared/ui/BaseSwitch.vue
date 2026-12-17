<script setup lang="ts">
import { useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../i18n/index.ts';

// A setting that turns on or off at once, in its card. The hint shows under the label, which it does not name:
// it describes the switch. A warning turns the card into the warning box, as the free models switch does when on.
const { label, hint, disabled, isWarning } = defineProps<{
  label: Text | string;
  hint?: Text | string;
  disabled?: boolean;
  isWarning?: boolean;
}>();
const checked = defineModel<boolean>({ required: true });

const id = useId();
const hintId = `${id}-hint`;
</script>

<template>
  <div :class="['card', 'switch-row', { 'banner-inline': isWarning }]">
    <label class="connector-text" :for="id">
      <span class="connector-name"><AppText :text="label" /></span>
      <span v-if="hint !== undefined" :id="hintId" class="muted" aria-hidden="true"><AppText :text="hint" /></span>
    </label>
    <input
      :id="id"
      v-model="checked"
      class="switch"
      type="checkbox"
      role="switch"
      :disabled="disabled"
      :aria-describedby="hint === undefined ? undefined : hintId"
    />
  </div>
</template>
