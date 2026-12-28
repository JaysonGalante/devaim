<script setup lang="ts">
import { computed, markRaw, reactive, ref } from 'vue';
import BaseRadioCards from './BaseRadioCards.vue';
import type { RadioCard } from './fields.ts';

type Type = 'bug' | 'feature' | 'free';
const CARDS = markRaw<RadioCard<Type>[]>([
  { value: 'bug', label: 'Bug investigation', description: 'Find the root cause, then rank the possible fixes.', badge: 'Suggested' },
  { value: 'feature', label: 'Feature implementation', description: 'Settle the decisions, implement, then review.' },
  { value: 'free', label: 'Free project', description: 'A spike, a refactor or a question.' },
]);
const LIMITED_CARDS = markRaw(CARDS.map((card) => ({ ...card, badge: undefined, disabled: card.value !== 'free' })));
const type = ref<Type | null>('bug');
const freeType = ref<Type | null>('free');
const state = reactive({ hasHint: true, disabled: false });
const hint = computed(() => (state.hasHint ? 'Suggested from the label bug.' : undefined));
</script>

<template>
  <Story title="Forms/BaseRadioCards">
    <Variant title="Playground">
      <BaseRadioCards v-model="type" legend="Kind of project" :hint="hint" :options="CARDS" :disabled="state.disabled" />
      <template #controls>
        <HstCheckbox v-model="state.hasHint" title="hint" />
        <HstCheckbox v-model="state.disabled" title="disabled" />
      </template>
    </Variant>
    <Variant title="One under the other">
      <BaseRadioCards v-model="type" legend="Kind of project" :options="CARDS" is-stacked />
    </Variant>
    <Variant title="Cards that cannot be chosen">
      <BaseRadioCards
        v-model="freeType"
        legend="Kind of project"
        hint="The other kinds need an issue or a card."
        :options="LIMITED_CARDS"
      />
    </Variant>
  </Story>
</template>
