<script setup lang="ts" generic="Value extends string">
import { useId, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import BaseFieldset from './BaseFieldset.vue';
import type { RadioCard, RadioCardsHandle } from './fields.ts';

// One choice among a few options, each on a card with its description, such as the type of a new project. The marker slot
// draws what goes in the corner of a card, such as a dot of color. The arrow keys move between the cards that can be chosen,
// and the number of a card chooses it. The numbers work only while the focus is in the cards, as a key alone can come from
// a voice command (WCAG 2.1.4). The model is null while nothing is chosen. disabled turns the whole group off. focus() of
// the template ref goes to the card chosen, or else to the first one. isStacked puts them one under the other, for long
// descriptions, such as the answers to a question of the agent.
const { legend, hint, options, isStacked } = defineProps<{
  legend: Text | string;
  hint?: Text | string;
  options: ReadonlyArray<RadioCard<Value>>;
  isStacked?: boolean;
}>();
defineSlots<{ marker?(props: { value: Value }): unknown }>();
const value = defineModel<Value | null>({ required: true });

const id = useId();
const inputs = useTemplateRef<HTMLInputElement[]>('inputs');

const findInput = (wanted: Value) => inputs.value?.find((input) => input.value === wanted);

function chooseByNumber(event: KeyboardEvent): void {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  // On a French keyboard, the key 1 gives & without Shift: the place of the key counts too.
  const option = options.find((_, index) => {
    const number = String(index + 1);
    return event.key === number || (event.code === `Digit${number}` && !event.shiftKey);
  });
  if (!option || option.disabled) return;
  event.preventDefault();
  value.value = option.value;
  findInput(option.value)?.focus();
}

defineExpose({
  focus: () => {
    const target = options.find((option) => option.value === value.value) ?? options.find((option) => !option.disabled);
    if (target) findInput(target.value)?.focus();
  },
} satisfies RadioCardsHandle);
</script>

<template>
  <BaseFieldset :legend="legend" :hint="hint" is-spaced @keydown="chooseByNumber">
    <div class="radio-cards" :class="{ 'radio-cards-stacked': isStacked }">
      <label v-for="(option, index) in options" :key="option.value" class="radio-card">
        <input
          ref="inputs"
          v-model="value"
          class="radio-card-input"
          type="radio"
          :name="id"
          :value="option.value"
          :disabled="option.disabled"
          :aria-labelledby="`${id}-${option.value}-label`"
          :aria-describedby="`${option.badge ? `${id}-${option.value}-badge ` : ''}${id}-${option.value}-description`"
          :aria-keyshortcuts="String(index + 1)"
        />
        <span class="radio-card-corner"
          ><slot name="marker" :value="option.value" /><kbd aria-hidden="true">{{ index + 1 }}</kbd></span
        >
        <span class="radio-card-title">
          <span :id="`${id}-${option.value}-label`"><AppText :text="option.label" /></span>
          <span v-if="option.badge" :id="`${id}-${option.value}-badge`" class="radio-card-badge"><AppText :text="option.badge" /></span>
        </span>
        <span :id="`${id}-${option.value}-description`" class="radio-card-description"><AppText :text="option.description" /></span>
      </label>
    </div>
  </BaseFieldset>
</template>
