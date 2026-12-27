<script setup lang="ts" generic="Option extends { readonly id: string }, TabId extends string">
import { computed, ref, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';
import type { ComboboxGroup, TextInputHandle } from '../forms/fields.ts';
import BaseCombobox from '../forms/BaseCombobox.vue';
import BaseIcon from '../layout/BaseIcon.vue';
import type { ViewPart } from '../layout/layouts.ts';
import BaseTabStrip from '../layout/BaseTabStrip.vue';
import BaseStatusMessage from '../messages/BaseStatusMessage.vue';
import type { PopoverHandle } from './overlays.ts';
import { usePopover } from './use-popover.ts';

// A choice among many, as wide as the place it is in: a button that shows the one chosen, and a panel under it with a search
// field, tabs and what matches. The screen draws the one chosen in the value slot, and names the button with buttonLabel, which
// holds the words of that slot. isMarked puts a red dot on the button, such as when another choice needs the user: the name of
// the button must say it too.
// The screen decides what matches, as for BaseCombobox: it gives the options of the tab in groups, already filtered, with
// emptyMessage for when there is none. Fewer than two tabs show no tab. The focus goes to the field. The arrows move through the
// options, from the one chosen, or from the first one that matches what the user typed. Enter or a click reports choose, closes the
// panel and gives the focus back to the button. The footer slot goes under the list, for what the user can do besides choosing.
// Its actions leave the panel open: close() of the template ref closes it. The panel opens and closes as usePopover() says, and
// opened and closed report it. It has the limits of BasePopover: no BaseMenu nor BaseDialog in it, and it is in no BaseDialog.
const { label, buttonLabel, isMarked, placeholder, tabs, tabsLabel, groups, chosenId, emptyMessage } = defineProps<{
  // The name of the panel and of its field.
  label: Text | string;
  buttonLabel: Text | string;
  isMarked?: boolean;
  placeholder: Text | string;
  tabs: ReadonlyArray<ViewPart<TabId> & { readonly count: number }>;
  tabsLabel: Text | string;
  groups: ReadonlyArray<ComboboxGroup<Option>>;
  chosenId: string;
  emptyMessage: Text | string;
}>();
const emit = defineEmits<{ choose: [id: string]; opened: []; closed: [] }>();
defineSlots<{ value(): unknown; option(props: { option: Option }): unknown; footer?(): unknown }>();
const typed = defineModel<string>({ required: true });
const tab = defineModel<TabId>('tab', { required: true });

const render = useText();
const root = useTemplateRef<HTMLElement>('root');
const button = useTemplateRef<HTMLElement>('button');
const panel = useTemplateRef<HTMLElement>('panel');
const field = useTemplateRef<TextInputHandle>('field');

const optionIds = computed(() => groups.flatMap(({ options }) => options.map(({ id }) => id)));
// Where the arrows led, until the user types or goes to the other tab.
const movedTo = ref('');
const activeId = computed({
  get: () => {
    const { value: ids } = optionIds;
    return ids.find((id) => id === movedTo.value) ?? (typed.value === '' ? ids.find((id) => id === chosenId) : undefined) ?? ids[0] ?? '';
  },
  set: (id) => {
    movedTo.value = id;
  },
});
watch([typed, tab], () => {
  movedTo.value = '';
});

const { isOpen, toggle, close, closeOnEscape, followFocus } = usePopover(
  { root, button, panel },
  {
    hasButtonWidth: true,
    opened: () => {
      field.value?.focus();
      emit('opened');
    },
    closed: () => {
      movedTo.value = '';
      emit('closed');
    },
  },
);

function choose(id: string): void {
  if (id === '') return;
  close();
  emit('choose', id);
}

defineExpose({ close } satisfies PopoverHandle);
</script>

<template>
  <div ref="root" class="popover-root" @focusout="followFocus" @keydown="closeOnEscape">
    <button
      ref="button"
      class="search-picker-button"
      type="button"
      :aria-label="render(buttonLabel)"
      aria-haspopup="dialog"
      :aria-expanded="isOpen"
      @click="toggle"
      @keydown.down.prevent="isOpen || toggle()"
    >
      <span class="search-picker-value"><slot name="value" /></span>
      <span class="search-picker-chevron">
        <BaseIcon name="chevron" />
        <span v-if="isMarked" class="search-picker-mark"></span>
      </span>
    </button>
    <div v-if="isOpen" ref="panel" class="popover search-picker" role="dialog" :aria-label="render(label)" tabindex="-1">
      <form class="search-picker-form" @submit.prevent="choose(activeId)">
        <BaseCombobox
          ref="field"
          v-model="typed"
          v-model:active-id="activeId"
          :label="label"
          :placeholder="placeholder"
          icon="search"
          :groups="groups"
          :current-id="chosenId"
          @choose="choose"
        >
          <template #notice>
            <BaseTabStrip v-if="tabs.length > 1" :tabs="tabs" :selected="tab" :label="tabsLabel" @show="tab = $event" />
            <BaseStatusMessage class="search-picker-empty" :message="optionIds.length === 0 ? emptyMessage : null" />
          </template>
          <template #option="{ option }"><slot name="option" :option="option" /></template>
        </BaseCombobox>
      </form>
      <div v-if="$slots.footer" class="search-picker-footer"><slot name="footer" /></div>
    </div>
  </div>
</template>
