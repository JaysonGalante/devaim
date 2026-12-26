<script setup lang="ts" generic="Value extends string">
import { useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import type { SelectOption } from './fields.ts';

// One choice among a few options, side by side in one box, such as the views of a panel. label names the group for screen
// readers only. The arrow keys move between the options and choose at once. The model is null while nothing is chosen yet,
// such as before a first read, and takes the type of the values of the options.
const { label, options } = defineProps<{ label: Text | string; options: readonly SelectOption<Value>[] }>();
const value = defineModel<Value | null>({ required: true });

const render = useText();
const name = useId();
</script>

<template>
  <div class="segmented-control" role="radiogroup" :aria-label="render(label)">
    <label v-for="option in options" :key="option.value" class="segment" :data-label="render(option.label)">
      <input v-model="value" class="segment-input" type="radio" :name="name" :value="option.value" />
      <AppText :text="option.label" />
    </label>
  </div>
</template>
