<script setup lang="ts" generic="Value extends string">
import { onMounted, useId, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import type { RadioListGroup } from './fields.ts';

// One choice among many that stay in view, each on its line, such as a theme: BaseRadioGroup is for a few, and BaseSearchPicker for a
// list that opens. A click chooses, and so do the arrow keys, as the whole list is one stop of the Tab key. The options come in groups,
// each under its name. The after slot draws what shows at the end of a line. The list scrolls once the screen limits its height. It opens
// on the option chosen, and the page around it stays where it is. The screen gives the options already filtered: the one chosen can be
// missing. isFiltered says that a search is on: the list then starts at its first match, and goes back to the option chosen after it.
const { label, groups, isFiltered } = defineProps<{
  label: Text | string;
  groups: ReadonlyArray<RadioListGroup<Value>>;
  isFiltered?: boolean;
}>();
defineSlots<{ after?(props: { value: Value }): unknown }>();
const value = defineModel<Value>({ required: true });

const render = useText();
const id = useId();
const list = useTemplateRef<HTMLElement>('list');

function scrollToStart(): void {
  if (!list.value) return;
  const chosen = isFiltered ? null : list.value.querySelector(':checked')?.parentElement;
  list.value.scrollTop = chosen ? chosen.offsetTop - list.value.clientHeight / 2 : 0;
}
onMounted(scrollToStart);
watch(() => groups, scrollToStart, { flush: 'post' });
</script>

<template>
  <div ref="list" class="radio-list" role="radiogroup" :aria-label="render(label)">
    <div
      v-for="group in groups"
      :key="group.id"
      :role="group.label === undefined ? undefined : 'group'"
      :aria-labelledby="group.label === undefined ? undefined : `${id}-${group.id}`"
    >
      <p v-if="group.label !== undefined" :id="`${id}-${group.id}`" class="radio-list-title"><AppText :text="group.label" /></p>
      <label v-for="option in group.options" :key="option.value" class="radio-list-option">
        <input v-model="value" class="radio-list-input" type="radio" :name="id" :value="option.value" />
        <span class="radio-list-label"><AppText :text="option.label" /></span>
        <slot name="after" :value="option.value" />
      </label>
    </div>
  </div>
</template>
