<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { computed, reactive, ref } from 'vue';
import BaseLinkButton from '../actions/BaseLinkButton.vue';
import BaseSearchPicker from './BaseSearchPicker.vue';

type Tab = 'fruits' | 'vegetables';
const FOOD: Record<Tab, readonly string[]> = {
  fruits: [
    'Apple',
    'Apricot',
    'Banana',
    'Blueberry',
    'Cherry',
    'Fig',
    'Grape',
    'Kiwi',
    'Lemon',
    'Mango',
    'Orange',
    'Peach',
    'Pear',
    'Plum',
  ],
  vegetables: ['Carrot', 'Leek', 'Potato'],
};
const state = reactive({ isMarked: true, hasFooter: true });
const typed = ref('');
const tab = ref<Tab>('fruits');
const chosen = ref('Cherry');
const listMatches = (id: Tab) => FOOD[id].filter((name) => name.toLowerCase().includes(typed.value.toLowerCase()));
const tabs = computed(() => [
  { id: 'fruits' as const, label: 'Fruits', count: listMatches('fruits').length },
  { id: 'vegetables' as const, label: 'Vegetables', count: listMatches('vegetables').length },
]);
const groups = computed(() => {
  const options = listMatches(tab.value).map((id) => ({ id }));
  return options.length > 0 ? [{ id: tab.value, label: tab.value, isLabelHidden: true, options }] : [];
});

function choose(id: string): void {
  chosen.value = id;
  logEvent('choose', id);
}
</script>

<template>
  <Story title="Overlays/BaseSearchPicker">
    <Variant title="Playground">
      <div style="display: flex; max-width: 480px">
        <BaseSearchPicker
          v-model="typed"
          v-model:tab="tab"
          label="Food"
          :button-label="state.isMarked ? `Food: ${chosen}, another one needs you` : `Food: ${chosen}`"
          :is-marked="state.isMarked"
          placeholder="Search a food"
          :tabs="tabs"
          tabs-label="Kinds of food"
          :groups="groups"
          :chosen-id="chosen"
          empty-message="Nothing matches."
          @choose="choose"
          @opened="logEvent('opened', null)"
          @closed="typed = ''"
        >
          <template #value>{{ chosen }}</template>
          <template #option="{ option }">
            <p style="margin: 0; padding: 6px 12px">{{ option.id }}</p>
          </template>
          <template v-if="state.hasFooter" #footer>
            <BaseLinkButton label="+ Ask for another food" @click="logEvent('ask', null)" />
          </template>
        </BaseSearchPicker>
      </div>
      <template #controls>
        <HstCheckbox v-model="state.isMarked" title="isMarked" />
        <HstCheckbox v-model="state.hasFooter" title="footer" />
      </template>
    </Variant>
  </Story>
</template>
