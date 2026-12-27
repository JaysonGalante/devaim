<script setup lang="ts" generic="Id extends string">
import { computed, shallowReactive, useId, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import type { ShowOptions, ViewPart } from './layouts.ts';

// A strip of tabs over the panel of the one selected, which v-model holds; an unknown id selects the first tab. Each
// tab shows the slot of its id. A panel is created the first time its tab is selected, and kept while hidden, so it
// keeps its state. isEager creates them all at once, for panels that work while hidden, such as terminals. The arrow keys
// move to the next or previous tab, Home and End to the first or last, and select it.
// show reports each tab that the user selects, such as for its panel to take the focus: a click on the selected one
// counts, but not a key that stays on it. isFocusKept tells that a key selected it: the focus then stays on the tab.
const { tabs, label, isEager } = defineProps<{ tabs: readonly ViewPart<Id>[]; label: Text | string; isEager?: boolean }>();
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

watch(
  current,
  (tabId) => {
    if (tabId !== undefined) opened.add(tabId);
  },
  { immediate: true },
);

// The Tab key stops on the selected tab only. When the screen selects another one, the focus follows.
watch(
  current,
  (tabId) => {
    if (tabId !== undefined && [...buttons.values()].some((button) => button === document.activeElement)) buttons.get(tabId)?.focus();
  },
  { flush: 'post' },
);

function isCreated(tab: ViewPart<Id>): boolean {
  return isEager || opened.has(tab.id);
}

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
  selected.value = tab.id;
  emit('show', tab.id, { isFocusKept });
}

function moveWithKey(event: KeyboardEvent, tab: ViewPart<Id>): void {
  const step = KEY_STEPS[event.key];
  if (!step) return;
  event.preventDefault();
  const target = tabs.at(step(tabs.indexOf(tab)) % tabs.length);
  if (!target) return;
  if (target.id !== current.value) select(target, true);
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
        :aria-controls="isCreated(tab) ? panelId(tab) : undefined"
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
          v-if="isCreated(tab)"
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
