<script setup lang="ts" generic="Option extends { readonly id: string }">
import { computed, ref, useId, useTemplateRef, watch } from 'vue';
import { type Text, text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import BaseTextarea from './BaseTextarea.vue';
import type { ComboboxGroup, TextareaHandle } from './fields.ts';

defineOptions({ inheritAttrs: false });
// A BaseTextarea with a list over it, of what can go at the caret, such as the files of a project after an "@". The screen reads the
// text and the caret, and gives the options in groups while it has some: the list then opens. The focus stays in the text. While the
// list is open, the arrows move activeId through it, Enter, Tab or a click reports choose, and Escape reports dismiss: keydown reports
// every other key. The option slot draws an option, whose id holds no space. The props and the attributes of BaseTextarea reach it.
const { groups, listLabel, isOutdated } = defineProps<{
  groups: ReadonlyArray<ComboboxGroup<Option>>;
  listLabel: Text | string;
  // Other options are about to come, such as for what the user has just typed: no key takes one of these.
  isOutdated?: boolean;
}>();
const emit = defineEmits<{ choose: [id: string]; dismiss: []; keydown: [event: KeyboardEvent] }>();
defineSlots<{ option(props: { option: Option }): unknown }>();
const value = defineModel<string>({ required: true });
const caret = defineModel<number>('caret', { required: true });
const activeId = defineModel<string | null>('activeId', { required: true });

const render = useText();
const id = useId();
const listId = `${id}-list`;
const textarea = useTemplateRef<TextareaHandle>('textarea');
const hasFocus = ref(false);
const optionIds = computed(() => groups.flatMap(({ options }) => options.map((option) => option.id)));
const isOpen = computed(() => hasFocus.value && optionIds.value.length > 0);
const activeRowId = computed(() =>
  isOpen.value && activeId.value !== null && optionIds.value.includes(activeId.value) ? toRowId(activeId.value) : undefined,
);
const STEPS: Partial<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };

// The first one is active until the arrows move, and again once the active one is gone.
watch(
  optionIds,
  (ids) => {
    if (activeId.value === null || !ids.includes(activeId.value)) activeId.value = ids[0] ?? null;
  },
  { immediate: true },
);
watch(
  activeRowId,
  (rowId) => {
    if (rowId) document.getElementById(rowId)?.scrollIntoView({ block: 'nearest' });
  },
  { flush: 'post' },
);

function toRowId(optionId: string): string {
  return `${id}-option-${optionId}`;
}

function noteCaret(): void {
  caret.value = textarea.value?.readCaret() ?? 0;
}

function onKeydown(event: KeyboardEvent): void {
  if (!isOpen.value || !takeKey(event)) emit('keydown', event);
}

// Gives whether the key was for the list.
function takeKey(event: KeyboardEvent): boolean {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  const step = STEPS[event.key];
  if (step !== undefined) move(step);
  else if (event.key === 'Escape') emit('dismiss');
  else if ((event.key === 'Enter' || event.key === 'Tab') && activeId.value !== null && !isOutdated) emit('choose', activeId.value);
  else return false;
  event.preventDefault();
  return true;
}

function move(step: 1 | -1): void {
  const ids = optionIds.value;
  const index = activeId.value === null ? -1 : ids.indexOf(activeId.value);
  activeId.value = ids[(index + step + ids.length) % ids.length] ?? null;
}

defineExpose({
  focus: () => {
    textarea.value?.focus();
  },
  readCaret: () => textarea.value?.readCaret() ?? 0,
  moveCaret: (position) => {
    textarea.value?.moveCaret(position);
    noteCaret();
  },
} satisfies TextareaHandle);
</script>

<template>
  <div class="suggesting">
    <BaseTextarea
      v-bind="$attrs"
      ref="textarea"
      v-model="value"
      aria-autocomplete="list"
      :aria-controls="isOpen ? listId : undefined"
      :aria-activedescendant="activeRowId"
      @input="noteCaret"
      @keyup="noteCaret"
      @click="noteCaret"
      @focus="hasFocus = true"
      @blur="hasFocus = false"
      @keydown="onKeydown"
    />
    <!-- The press would take the focus from the text. -->
    <div v-if="isOpen" :id="listId" class="suggestions" role="listbox" :aria-label="render(listLabel)" @mousedown.prevent>
      <div v-for="group in groups" :key="group.id" role="group" :aria-labelledby="`${id}-group-${group.id}`">
        <span :id="`${id}-group-${group.id}`" :class="group.isLabelHidden ? 'visually-hidden' : 'combobox-group-label'"
          ><AppText :text="group.label"
        /></span>
        <div
          v-for="option in group.options"
          :id="toRowId(option.id)"
          :key="option.id"
          class="combobox-option"
          role="option"
          :aria-selected="option.id === activeId"
          @click="emit('choose', option.id)"
        >
          <slot name="option" :option="option" />
        </div>
      </div>
    </div>
    <span class="visually-hidden" aria-live="polite">
      <AppText v-if="isOpen" :text="text('common.suggestionCount', { count: String(optionIds.length) })" />
    </span>
  </div>
</template>
