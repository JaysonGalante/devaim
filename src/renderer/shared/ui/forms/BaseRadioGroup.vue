<script setup lang="ts" generic="Value extends string">
import { useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import BaseFieldset from './BaseFieldset.vue';
import type { SelectOption } from './fields.ts';

// One choice among a few options shown side by side, under a legend. The arrow keys move between the options.
// The default slot follows the options in the group, such as the fields of the option chosen. disabled turns the
// whole group off. The model takes the type of the values of the options, such as a theme.
const { legend, hint, options } = defineProps<{ legend: Text | string; hint?: Text | string; options: readonly SelectOption<Value>[] }>();
defineSlots<{ default?(): unknown }>();
const value = defineModel<Value>({ required: true });

const name = useId();
</script>

<template>
  <BaseFieldset :legend="legend" :hint="hint">
    <div class="radio-row">
      <label v-for="option in options" :key="option.value" class="radio-option">
        <input v-model="value" type="radio" :name="name" :value="option.value" />
        <AppText :text="option.label" />
      </label>
    </div>
    <slot />
  </BaseFieldset>
</template>
