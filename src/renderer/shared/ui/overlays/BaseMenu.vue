<script setup lang="ts" generic="Id extends string">
import { nextTick, onBeforeUnmount, ref, useId, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import type { MenuItem } from './overlays.ts';
import { placePopover } from './popover.ts';

// The button of a row that opens a menu of its actions, under the button, or over it when the menu does not fit. The
// label names the button and is its tooltip; the attributes, such as disabled or data-focus-key, go to the button,
// apart from its id, which names the menu. The menu takes the focus on its first action, or on its last when the up
// arrow opens it. The arrow keys move between the actions, Home and End go to the first and the last. Escape, Tab or a
// pointer pressed outside the menu closes it, and the focus goes back to the button. Choosing an action closes the
// menu, gives the focus back to the button, then reports the action, so a dialog it opens gives the focus back there.
// The menu opens at the end of the body: it does not open from inside a modal dialog, which keeps the body out of reach.
defineOptions({ inheritAttrs: false });
const { label, items } = defineProps<{ label: Text | string; items: readonly MenuItem<Id>[] }>();
const emit = defineEmits<{ select: [itemId: Id] }>();

const render = useText();
const id = useId();
const buttonId = `${id}-button`;
const menuId = `${id}-menu`;
const isOpen = ref(false);
const button = useTemplateRef<HTMLButtonElement>('button');
const menu = useTemplateRef<HTMLDivElement>('menu');
const KEY_STEPS: Partial<Record<string, (index: number) => number>> = {
  ArrowDown: (index) => index + 1,
  ArrowUp: (index) => index - 1,
  Home: () => 0,
  End: () => -1,
};

onBeforeUnmount(stopClosingOnOutsidePointer);

async function open(focused: 'first' | 'last'): Promise<void> {
  isOpen.value = true;
  await nextTick();
  if (!menu.value || !button.value) return;
  placePopover(menu.value, button.value);
  const actions = listActions();
  (focused === 'first' ? actions[0] : actions.at(-1))?.focus();
  document.addEventListener('pointerdown', closeOnOutsidePointer, true);
}

function close(): void {
  if (!isOpen.value) return;
  isOpen.value = false;
  stopClosingOnOutsidePointer();
  button.value?.focus();
}

function toggle(): void {
  if (isOpen.value) close();
  else void open('first');
}

function openWithKey(event: KeyboardEvent): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  void open(event.key === 'ArrowDown' ? 'first' : 'last');
}

function moveWithKey(event: KeyboardEvent): void {
  if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault();
    close();
    return;
  }
  const step = KEY_STEPS[event.key];
  if (!step) return;
  event.preventDefault();
  const actions = listActions();
  const index = actions.findIndex((action) => action === document.activeElement);
  actions.at(step(index) % actions.length)?.focus();
}

function choose(item: MenuItem<Id>): void {
  close();
  emit('select', item.id);
}

// A pointer pressed on the button leaves the menu to its click, which closes it.
function closeOnOutsidePointer(event: PointerEvent): void {
  const target = event.target;
  if (target instanceof Node && (menu.value?.contains(target) || button.value?.contains(target))) return;
  close();
}

function stopClosingOnOutsidePointer(): void {
  document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
}

function listActions(): HTMLButtonElement[] {
  return [...(menu.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
}
</script>

<template>
  <button
    v-bind="$attrs"
    :id="buttonId"
    ref="button"
    class="row-menu-button"
    type="button"
    :title="render(label)"
    :aria-label="render(label)"
    aria-haspopup="menu"
    :aria-expanded="isOpen"
    :aria-controls="isOpen ? menuId : undefined"
    @click="toggle"
    @keydown="openWithKey"
  >
    <BaseIcon name="more" />
  </button>
  <Teleport to="body">
    <div v-if="isOpen" :id="menuId" ref="menu" class="menu" role="menu" :aria-labelledby="buttonId" @keydown="moveWithKey">
      <button
        v-for="item in items"
        :key="item.id"
        :class="['menu-item', { 'is-danger': item.isDanger }]"
        type="button"
        role="menuitem"
        tabindex="-1"
        @click="choose(item)"
      >
        <AppText :text="item.label" />
      </button>
    </div>
  </Teleport>
</template>
