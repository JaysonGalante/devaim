<script setup lang="ts" generic="Id extends string">
import { computed, shallowReactive, useId, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import type { ShowOptions, TabsHandle, ViewPart } from './layouts.ts';
import BaseTabStrip from './BaseTabStrip.vue';

// A strip of tabs over the panel of the one selected, which v-model holds; an unknown id selects the first tab. Each
// tab shows the slot of its id. A panel is created the first time its tab is selected, and kept while hidden, so it
// keeps its state. isEager creates them all at once, for panels that work while hidden, such as terminals. The arrow keys
// move to the next or previous tab, Home and End to the first or last, and select it.
// show reports each tab that the user selects, such as for its panel to take the focus: a click on the selected one
// counts, but not a key that stays on it. isFocusKept tells that a key selected it: the focus then stays on the tab.
// takeFocus() of the template ref gives the focus to the selected tab, unless something in the tabs has it.
const { tabs, label, isEager } = defineProps<{ tabs: readonly ViewPart<Id>[]; label: Text | string; isEager?: boolean }>();
const emit = defineEmits<{ show: [tabId: Id, options: ShowOptions] }>();
defineSlots<{ [TabId in Id]?: () => unknown }>();
const selected = defineModel<Id>({ required: true });

const id = useId();
const root = useTemplateRef<HTMLDivElement>('root');
const opened = shallowReactive(new Set<Id>());
const current = computed(() => tabs.find((tab) => tab.id === selected.value)?.id ?? tabs[0]?.id);

watch(
  current,
  (tabId) => {
    if (tabId !== undefined) opened.add(tabId);
  },
  { immediate: true },
);

const isCreated = (tabId: Id) => isEager || opened.has(tabId);
const buildTabId = (tabId: Id) => `${id}-tab-${tabId}`;
const buildPanelId = (tabId: Id) => `${id}-panel-${tabId}`;

function select(tabId: Id, options: ShowOptions): void {
  selected.value = tabId;
  emit('show', tabId, options);
}

defineExpose({
  takeFocus: () => {
    if (root.value?.contains(document.activeElement)) return;
    root.value?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  },
} satisfies TabsHandle);
</script>

<template>
  <div ref="root" class="tab-group">
    <BaseTabStrip
      :tabs="tabs"
      :selected="current"
      :label="label"
      :tab-id="buildTabId"
      :panel-id="(tabId) => (isCreated(tabId) ? buildPanelId(tabId) : undefined)"
      @show="select"
    />
    <div class="tab-body">
      <template v-for="tab in tabs" :key="tab.id">
        <div
          v-if="isCreated(tab.id)"
          :id="buildPanelId(tab.id)"
          class="tab-panel"
          role="tabpanel"
          :aria-labelledby="buildTabId(tab.id)"
          :hidden="tab.id !== current"
        >
          <slot :name="tab.id" />
        </div>
      </template>
    </div>
  </div>
</template>
