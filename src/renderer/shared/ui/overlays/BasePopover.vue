<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import type { IconName } from '../icons.ts';
import type { PopoverHandle } from './overlays.ts';
import { placePopover } from './popover.ts';

// An icon button that opens a panel under it, or over it when the panel does not fit, such as the bell of the
// notifications. The label names the button and is its tooltip. The count shows on its corner unless it is 0, for the
// eyes only: the label says it too. The panel is a dialog named by its title, which leaves the window in reach. Its
// actions slot goes beside the title. Its content is created each time it opens.
// The panel takes the focus, then opened tells the screen, which may give it to a control of the content. A second
// click on the button, Escape, a pointer pressed outside and the focus leaving close it, then closed tells the screen.
// Escape gives the focus back to the button, as close() of the template ref does while the panel is open. The panel
// takes the focus of a control of it that goes, such as a button that removes itself, and stays open.
// It holds no BaseMenu and no BaseDialog, which take the focus out of it, and it does not open from inside a BaseDialog,
// which the same Escape would close.
const { icon, label, title, count = 0 } = defineProps<{ icon: IconName; label: Text | string; title: Text | string; count?: number }>();
const emit = defineEmits<{ opened: []; closed: [] }>();
defineSlots<{ default(): unknown; actions?(): unknown }>();

const render = useText();
const titleId = useId();
const isOpen = ref(false);
const root = useTemplateRef<HTMLDivElement>('root');
const button = useTemplateRef<HTMLButtonElement>('button');
const panel = useTemplateRef<HTMLDivElement>('panel');

onBeforeUnmount(stopClosingOnOutsidePointer);

async function open(): Promise<void> {
  isOpen.value = true;
  await nextTick();
  if (!panel.value || !button.value) return;
  placePopover(panel.value, button.value);
  document.addEventListener('pointerdown', closeOnOutsidePointer, true);
  panel.value.focus();
  emit('opened');
}

function hide(): void {
  if (!isOpen.value) return;
  isOpen.value = false;
  stopClosingOnOutsidePointer();
  emit('closed');
}

function close(): void {
  if (!isOpen.value) return;
  hide();
  button.value?.focus();
}

function toggle(): void {
  if (isOpen.value) close();
  else void open();
}

function closeOnEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape') close();
}

// The focus leaves for another control of the window, or with the window, as when the user goes to another app: the
// panel closes. It goes nowhere when the control that had it is removed or disabled: the panel takes it.
function followFocus(event: FocusEvent): void {
  if (isInside(event.relatedTarget)) return;
  if (event.relatedTarget === null && document.hasFocus()) void takeLostFocus();
  else hide();
}

async function takeLostFocus(): Promise<void> {
  await nextTick();
  if (document.activeElement === document.body) panel.value?.focus();
}

function closeOnOutsidePointer(event: PointerEvent): void {
  if (!isInside(event.target)) hide();
}

function isInside(target: EventTarget | null): boolean {
  return target instanceof Node && (root.value?.contains(target) ?? false);
}

function stopClosingOnOutsidePointer(): void {
  document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
}

defineExpose({ close } satisfies PopoverHandle);
</script>

<template>
  <div ref="root" class="popover-root" @focusout="followFocus" @keydown="closeOnEscape">
    <button
      ref="button"
      class="icon-button popover-button"
      type="button"
      :title="render(label)"
      :aria-label="render(label)"
      aria-haspopup="dialog"
      :aria-expanded="isOpen"
      @click="toggle"
    >
      <BaseIcon :name="icon" />
      <span v-if="count > 0" class="popover-count" aria-hidden="true">{{ count }}</span>
    </button>
    <!-- Focusable, so that a press on its title or between its controls leaves the focus in it, and it stays open. -->
    <div v-if="isOpen" ref="panel" class="popover" role="dialog" :aria-labelledby="titleId" tabindex="-1">
      <div class="popover-header">
        <h2 :id="titleId" class="popover-title"><AppText :text="title" /></h2>
        <slot name="actions" />
      </div>
      <slot />
    </div>
  </div>
</template>
