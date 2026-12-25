<script setup lang="ts">
import { useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// A checkbox and its label on one line, described by the hint under them.
const { label, hint, disabled } = defineProps<{ label: Text | string; hint?: Text | string; disabled?: boolean }>();
const checked = defineModel<boolean>({ required: true });

const id = useId();
const hintId = `${id}-hint`;
</script>

<template>
  <div class="field">
    <label class="checkbox-option" :for="id">
      <input :id="id" v-model="checked" type="checkbox" :disabled="disabled" :aria-describedby="hint === undefined ? undefined : hintId" />
      <AppText :text="label" />
    </label>
    <p v-if="hint !== undefined" :id="hintId" class="field-hint"><AppText :text="hint" /></p>
  </div>
</template>
