<script setup lang="ts" generic="Value extends string">
import { computed, useId } from 'vue';
import { AppText } from '../../i18n/index.ts';
import type { CheckboxOption } from './fields.ts';

// A list of options the user checks, such as the items of an import: each on its line, named by its label and
// described by its hint, which shows under the label, then what the after slot draws for it, such as a count. The
// model holds the values checked, in the order of the options, and takes their type.
const { options } = defineProps<{ options: readonly CheckboxOption<Value>[] }>();
defineSlots<{ after?(props: { option: CheckboxOption<Value> }): unknown }>();
const checked = defineModel<readonly Value[]>({ required: true });

const id = useId();
// Each option with whether it is checked, for v-model, which sets the checkbox as the other controls of shared/ui do:
// a :checked binding would also write the checked attribute, which the old screens never drew.
const rows = computed(() =>
  options.map((option) => ({
    option,
    get isChecked(): boolean {
      return checked.value.includes(option.value);
    },
    set isChecked(isChecked: boolean) {
      checked.value = options
        .filter((candidate) => (candidate.value === option.value ? isChecked : checked.value.includes(candidate.value)))
        .map((candidate) => candidate.value);
    },
  })),
);
</script>

<template>
  <ul class="connector-list">
    <li v-for="(row, index) in rows" :key="row.option.value" class="connector">
      <input
        :id="`${id}-${index}`"
        v-model="row.isChecked"
        type="checkbox"
        :disabled="row.option.disabled"
        :aria-describedby="row.option.hint === undefined ? undefined : `${id}-${index}-hint`"
      />
      <label class="connector-text" :for="`${id}-${index}`">
        <span class="connector-name"><AppText :text="row.option.label" /></span>
        <span v-if="row.option.hint !== undefined" :id="`${id}-${index}-hint`" class="muted" aria-hidden="true"
          ><AppText :text="row.option.hint"
        /></span>
      </label>
      <slot name="after" :option="row.option" />
    </li>
  </ul>
</template>
