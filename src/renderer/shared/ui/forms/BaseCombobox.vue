<script setup lang="ts" generic="Option extends { readonly id: string }">
import { computed, onMounted, useId, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import BaseErrorMessage from '../messages/BaseErrorMessage.vue';
import BaseIcon from '../layout/BaseIcon.vue';
import type { IconName } from '../icons.ts';
import type { ComboboxGroup, TextInputHandle } from './fields.ts';

defineOptions({ inheritAttrs: false });
// A field and the list of what matches it, always open under it, as in a command palette. The screen decides what matches: it
// gives the options in groups, and draws each in the option slot. An id holds no space, as it is part of the one of its row.
// The focus stays in the field: the up and down arrows move activeId through the options, around the ends of the list. A
// click reports choose. Enter submits the form, and the screen then takes the active option. The last group stays in view, and
// the others scroll. isLabelHidden keeps the name of a group for the screen readers. currentId is the option chosen before, which
// is marked. The notice slot goes between the field and the list. The error is tied to the field; each new
// announcement says it again. Other attributes, such as a key to listen to, reach the field. focus() gives it the focus.
const {
  label,
  placeholder,
  icon,
  groups,
  currentId,
  error = null,
} = defineProps<{
  label: Text | string;
  placeholder?: Text | string;
  icon?: IconName;
  groups: ReadonlyArray<ComboboxGroup<Option>>;
  currentId?: string;
  error?: unknown;
  announcement?: number;
}>();
const emit = defineEmits<{ choose: [id: string] }>();
defineSlots<{ option(props: { option: Option }): unknown; notice?(): unknown }>();
const typed = defineModel<string>({ required: true });
const activeId = defineModel<string>('activeId', { required: true });

const render = useText();
const id = useId();
const [listId, errorId] = [`${id}-list`, `${id}-error`];
const input = useTemplateRef<HTMLInputElement>('input');
const optionIds = computed(() => groups.flatMap(({ options }) => options.map((option) => option.id)));
const hasError = computed(() => error !== null && error !== undefined);
const activeRowId = computed(() => (optionIds.value.includes(activeId.value) ? toRowId(activeId.value) : undefined));

const toRowId = (optionId: string) => `${id}-option-${optionId}`;

function move(event: KeyboardEvent, step: 1 | -1): void {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  const { length } = optionIds.value;
  const next = optionIds.value[(optionIds.value.indexOf(activeId.value) + step + length) % length];
  if (next !== undefined) activeId.value = next;
}

function scrollToActive(): void {
  if (activeRowId.value) document.getElementById(activeRowId.value)?.scrollIntoView({ block: 'nearest' });
}

watch(activeRowId, scrollToActive, { flush: 'post' });
onMounted(scrollToActive);

defineExpose({
  focus: () => {
    input.value?.focus();
  },
} satisfies TextInputHandle);
</script>

<template>
  <div class="combobox">
    <div class="combobox-field">
      <BaseIcon v-if="icon" :name="icon" />
      <input
        v-bind="$attrs"
        ref="input"
        v-model="typed"
        :class="['input', { 'has-icon': icon }]"
        type="text"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        aria-autocomplete="list"
        aria-expanded="true"
        :aria-controls="listId"
        :aria-activedescendant="activeRowId"
        :aria-label="render(label)"
        :aria-describedby="hasError ? errorId : undefined"
        :aria-invalid="hasError ? 'true' : undefined"
        :placeholder="placeholder === undefined ? undefined : render(placeholder)"
        @keydown.down="move($event, 1)"
        @keydown.up="move($event, -1)"
      />
    </div>
    <BaseErrorMessage :id="errorId" :error="error" :announcement="announcement" />
    <slot name="notice" />
    <div :id="listId" class="combobox-list" role="listbox" :aria-label="render(label)">
      <!-- Out of the tab order, where the browser puts a list that scrolls: the arrows move through it from the field. -->
      <div
        v-for="group in groups"
        :key="group.id"
        class="combobox-group"
        role="group"
        tabindex="-1"
        :aria-labelledby="`${id}-group-${group.id}`"
      >
        <span :id="`${id}-group-${group.id}`" :class="group.isLabelHidden ? 'visually-hidden' : 'combobox-group-label'"
          ><AppText :text="group.label"
        /></span>
        <!-- The press would take the focus from the field. -->
        <div
          v-for="option in group.options"
          :id="toRowId(option.id)"
          :key="option.id"
          class="combobox-option"
          role="option"
          :aria-selected="option.id === activeId"
          :aria-current="option.id === currentId || undefined"
          @mousedown.prevent
          @click="emit('choose', option.id)"
        >
          <slot name="option" :option="option" />
        </div>
      </div>
    </div>
  </div>
</template>
