<script setup lang="ts" generic="Id extends string">
import { watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import type { ShowOptions, ViewPart } from './layouts.ts';

// The buttons of tabs, for BaseTabs and BaseSearchPicker. selected is the id of one of them. The arrow keys move to the next or
// previous tab, Home and End to the first or last, and select it. show reports each tab that the user selects: a click on the
// selected one counts, but not a key that stays on it. isFocusKept tells that a key selected it.
// tabId and panelId build the ids that tie a tab and its panel. Without a panel, panelId gives nothing.
const { tabs, selected, label, tabId, panelId } = defineProps<{
  tabs: ReadonlyArray<ViewPart<Id> & { readonly count?: number }>;
  selected: Id | undefined;
  label: Text | string;
  tabId?: (id: Id) => string;
  panelId?: (id: Id) => string | undefined;
}>();
const emit = defineEmits<{ show: [tabId: Id, options: ShowOptions] }>();

const render = useText();
const buttons = new Map<Id, HTMLButtonElement>();
const KEY_STEPS: Partial<Record<string, (index: number) => number>> = {
  ArrowRight: (index) => index + 1,
  ArrowLeft: (index) => index - 1,
  Home: () => 0,
  End: () => -1,
};

// The Tab key stops on the selected tab only. When the screen selects another one, the focus follows.
watch(
  () => selected,
  (id) => {
    if (id !== undefined && [...buttons.values()].some((button) => button === document.activeElement)) buttons.get(id)?.focus();
  },
  { flush: 'post' },
);

function keepButton(id: Id, element: unknown): void {
  if (element instanceof HTMLButtonElement) buttons.set(id, element);
  else buttons.delete(id);
}

function moveWithKey(event: KeyboardEvent, index: number): void {
  const step = KEY_STEPS[event.key];
  if (!step) return;
  event.preventDefault();
  const target = tabs.at(step(index) % tabs.length);
  if (!target) return;
  if (target.id !== selected) emit('show', target.id, { isFocusKept: true });
  buttons.get(target.id)?.focus();
}
</script>

<template>
  <div class="tab-strip" role="tablist" :aria-label="render(label)">
    <button
      v-for="(tab, index) in tabs"
      :id="tabId?.(tab.id)"
      :key="tab.id"
      :ref="(element) => keepButton(tab.id, element)"
      :class="['tab', { 'is-active': tab.id === selected }]"
      role="tab"
      type="button"
      :aria-selected="tab.id === selected"
      :aria-controls="panelId?.(tab.id)"
      :tabindex="tab.id === selected ? 0 : -1"
      @click="emit('show', tab.id, { isFocusKept: false })"
      @keydown="moveWithKey($event, index)"
    >
      <AppText :text="tab.label" /><template v-if="tab.count !== undefined"
        >{{ ' ' }}<span class="tab-count">{{ tab.count }}</span></template
      >
    </button>
  </div>
</template>
