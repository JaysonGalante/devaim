<script setup lang="ts" generic="Id extends string">
import { computed, shallowReactive, useId, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import type { ShowOptions, ViewPart } from './layouts.ts';

// A strip of tabs over the panel of the one selected, which v-model holds; an unknown id selects the first tab. Each
// tab shows the slot of its id. A panel is created the first time its tab is selected, and kept while hidden, so it
// keeps its state, such as a terminal. The arrow keys move to the next or previous tab, Home and End to the first or
// last, and select it.
// show reports each time a tab shows: on mount, when the user selects a tab, the selected one included, and when
// the screen changes the model. isFocusKept tells that the keyboard selected it: its panel leaves the focus on the tab.
const { tabs, label } = defineProps<{ tabs: readonly ViewPart<Id>[]; label: Text | string }>();
const emit = defineEmits<{ show: [tabId: Id, options: ShowOptions] }>();
defineSlots<{ [TabId in Id]?: () => unknown }>();
const selected = defineModel<Id>({ required: true });

const render = useText();
const id = useId();
const opened = shallowReactive(new Set<Id>());
const buttons = new Map<Id, HTMLButtonElement>();
const KEY_STEPS: Partial<Record<string, (index: number) => number>> = {
  ArrowRight: (index) => index + 1,
  ArrowLeft: (index) => index - 1,
  Home: () => 0,
  End: () => -1,
};
const current = computed(() => tabs.find((tab) => tab.id === selected.value)?.id ?? tabs[0]?.id);
let isFocusKeptOnNextShow = false;

watch(
  current,
  (tabId) => {
    if (tabId === undefined) return;
    opened.add(tabId);
    emit('show', tabId, { isFocusKept: isFocusKeptOnNextShow });
    isFocusKeptOnNextShow = false;
  },
  { immediate: true },
);

function tabId(tab: ViewPart<Id>): string {
  return `${id}-tab-${tab.id}`;
}

function panelId(tab: ViewPart<Id>): string {
  return `${id}-panel-${tab.id}`;
}

function keepButton(tab: ViewPart<Id>, element: unknown): void {
  if (element instanceof HTMLButtonElement) buttons.set(tab.id, element);
  else buttons.delete(tab.id);
}

function select(tab: ViewPart<Id>, isFocusKept: boolean): void {
  if (tab.id === current.value) {
    emit('show', tab.id, { isFocusKept });
    return;
  }
  isFocusKeptOnNextShow = isFocusKept;
  selected.value = tab.id;
}

function moveWithKey(event: KeyboardEvent, tab: ViewPart<Id>): void {
  const step = KEY_STEPS[event.key];
  if (!step) return;
  event.preventDefault();
  const target = tabs.at(step(tabs.indexOf(tab)) % tabs.length);
  if (!target) return;
  select(target, true);
  buttons.get(target.id)?.focus();
}
</script>

<template>
  <div class="tab-group">
    <div class="tab-strip" role="tablist" :aria-label="render(label)">
      <button
        v-for="tab in tabs"
        :id="tabId(tab)"
        :key="tab.id"
        :ref="(element) => keepButton(tab, element)"
        :class="['tab', { 'is-active': tab.id === current }]"
        role="tab"
        type="button"
        :aria-selected="tab.id === current"
        :aria-controls="opened.has(tab.id) ? panelId(tab) : undefined"
        :tabindex="tab.id === current ? 0 : -1"
        @click="select(tab, false)"
        @keydown="moveWithKey($event, tab)"
      >
        <AppText :text="tab.label" />
      </button>
    </div>
    <div class="tab-body">
      <template v-for="tab in tabs" :key="tab.id">
        <div
          v-if="opened.has(tab.id)"
          :id="panelId(tab)"
          class="tab-panel"
          role="tabpanel"
          :aria-labelledby="tabId(tab)"
          :hidden="tab.id !== current"
        >
          <slot :name="tab.id" />
        </div>
      </template>
    </div>
  </div>
</template>
