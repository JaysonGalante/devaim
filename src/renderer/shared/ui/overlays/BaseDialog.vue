<script setup lang="ts">
import { computed, onBeforeUnmount, useId, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import type { DialogSize } from './overlays.ts';

// A modal dialog, open while v-model:open holds true, over the window, which stays out of reach until it closes. Bind
// it with v-model:open: Escape closes it, and the model follows. Its title names it; describedBy lists the ids of what
// describes it. Its content is created each time it opens, so a form starts afresh, and its footer holds its buttons.
// It reports when shown and each key pressed in it. The header slot draws the title with the id it is given.
// isForm makes the content a form, which reports submit; without it, a form inside keeps its own submit.
// While isBusy, as while its form is sent, Escape leaves it open and its content is marked busy. When it closes, it
// gives the focus back to the element that had it, or to its copy with the same data-focus-key when the screen drew it
// again, then reports closed: a screen that moves the focus elsewhere does it then.
const {
  title,
  size = 'wide',
  describedBy,
  isForm,
  isBusy,
} = defineProps<{
  title: Text | string;
  size?: DialogSize;
  describedBy?: readonly string[];
  isForm?: boolean;
  isBusy?: boolean;
}>();
const emit = defineEmits<{ submit: []; shown: []; closed: []; keydown: [event: KeyboardEvent] }>();
defineSlots<{ default(): unknown; header?(props: { titleId: string }): unknown; footer?(): unknown }>();
const isOpen = defineModel<boolean>('open', { required: true });

const titleId = useId();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const description = computed(() => (describedBy && describedBy.length > 0 ? describedBy.join(' ') : undefined));
let opener: Element | null = null;

watch(
  dialog,
  (element) => {
    if (!element || element.open) return;
    opener = document.activeElement;
    element.showModal();
    emit('shown');
  },
  { flush: 'post' },
);

watch(isOpen, (open) => {
  if (!open) closeAndGiveFocusBack();
});

onBeforeUnmount(closeAndGiveFocusBack);

// closedby="none" keeps Chromium from closing it on Escape, even on a second Escape, which a held cancel lets through.
function holdWhileBusy(event: Event): void {
  if (isBusy) event.preventDefault();
}

function submitForm(event: Event): void {
  event.preventDefault();
  emit('submit');
}

// A dialog drawn before this one, which the screen closed, reports its close late: it leaves this one open.
function followClose(event: Event): void {
  if (event.target === dialog.value) isOpen.value = false;
}

function closeAndGiveFocusBack(): void {
  const element = dialog.value;
  if (!element) return;
  if (element.open) element.close();
  focusOpener();
  emit('closed');
}

function focusOpener(): void {
  const element = opener;
  opener = null;
  if (!(element instanceof HTMLElement)) return;
  if (element.isConnected) {
    element.focus();
    return;
  }
  if (!element.dataset.focusKey) return;
  const copies = document.querySelectorAll<HTMLElement>(`[data-focus-key="${CSS.escape(element.dataset.focusKey)}"]`);
  [...copies].find((copy) => copy.checkVisibility())?.focus();
}
</script>

<template>
  <Teleport to="body">
    <dialog
      v-if="isOpen"
      ref="dialog"
      :class="['dialog', `dialog-${size}`]"
      :aria-labelledby="titleId"
      :aria-describedby="description"
      :closedby="isBusy ? 'none' : undefined"
      @keydown="emit('keydown', $event)"
      @cancel="holdWhileBusy"
      @close="followClose"
    >
      <component
        :is="isForm ? 'form' : 'div'"
        class="dialog-form"
        :aria-busy="isBusy ? 'true' : undefined"
        v-on="isForm ? { submit: submitForm } : {}"
      >
        <slot name="header" :title-id="titleId">
          <h2 :id="titleId" class="dialog-title"><AppText :text="title" /></h2>
        </slot>
        <slot />
        <div v-if="$slots.footer" class="dialog-footer"><slot name="footer" /></div>
      </component>
    </dialog>
  </Teleport>
</template>
