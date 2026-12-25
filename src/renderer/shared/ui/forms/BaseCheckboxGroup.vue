<script setup lang="ts" generic="Value extends string | number">
import { computed } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import type { SelectOption } from './fields.ts';

// Options side by side, any number of which the user checks, such as the days of a weekly run. label names the group
// for screen readers only: the options show what it is about. The model holds the values checked, in the order of the
// options, and takes their type.
const { label, options } = defineProps<{ label: Text | string; options: readonly SelectOption<Value>[] }>();
const checked = defineModel<readonly Value[]>({ required: true });

const render = useText();
// Each option with whether it is checked, for v-model, as in BaseCheckboxList.
const items = computed(() =>
  options.map((option) => ({
    option,
    get isChecked(): boolean {
      return checked.value.includes(option.value);
    },
    set isChecked(isChecked: boolean) {
      checked.value = options
        .map(({ value }) => value)
        .filter((value) => (value === option.value ? isChecked : checked.value.includes(value)));
    },
  })),
);
</script>

<template>
  <div class="checkbox-row" role="group" :aria-label="render(label)">
    <label v-for="item in items" :key="item.option.value" class="checkbox-option">
      <input v-model="item.isChecked" type="checkbox" />
      <AppText :text="item.option.label" />
    </label>
  </div>
</template>
