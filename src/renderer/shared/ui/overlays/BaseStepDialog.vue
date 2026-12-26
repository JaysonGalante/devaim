<script setup lang="ts">
import { type Text, text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import BaseIconButton from '../actions/BaseIconButton.vue';
import BaseDialog from './BaseDialog.vue';
import type { KeyHint } from './overlays.ts';

// A form in a few steps, in one modal dialog that keeps its size, such as the one of a new project. Bind it as a BaseDialog,
// with v-model:open; it reports submit and closed as it does. The screen draws the content of the step, and its buttons in
// the footer slot, beside the keys that work in it. The header says which step shows, and holds the button that closes the
// dialog. From the second step on, a button and the Backspace key report back, unless the key edits a field. A key held down
// changes the step once.
// The heading slot takes the place of the title for the eyes, such as with what the user chose: the title still names the
// dialog. While isBusy, as while the form is sent, nothing closes it or goes back, and its content is
// out of reach: the screen first moves the focus to a button of the footer.
const {
  title,
  step,
  stepCount,
  keyHints = [],
  isBusy,
} = defineProps<{ title: Text | string; step: number; stepCount: number; keyHints?: readonly KeyHint[]; isBusy?: boolean }>();
const emit = defineEmits<{ submit: []; back: []; closed: [] }>();
defineSlots<{ default(): unknown; heading?(): unknown; footer(): unknown }>();
const isOpen = defineModel<boolean>('open', { required: true });

const EDITED_FIELDS = 'input:not([type=radio], [type=checkbox]), select, textarea';

// The key that last changed the step, while it is held down: it must not go on in the next step, where Enter would send the
// form that the user has not seen, and Backspace erase what they typed. Enter may have opened the dialog.
let heldKey: string | null = 'Enter';

function onKeydown(event: KeyboardEvent): void {
  if (event.repeat && event.key === heldKey) {
    event.preventDefault();
    return;
  }
  heldKey = event.key === 'Enter' ? event.key : null;
  if (!canGoBack(event)) return;
  heldKey = event.key;
  event.preventDefault();
  emit('back');
}

function canGoBack(event: KeyboardEvent): boolean {
  if (event.key !== 'Backspace' || event.ctrlKey || event.metaKey || event.altKey || step === 1 || isBusy) return false;
  return !(event.target instanceof Element && event.target.matches(EDITED_FIELDS));
}
</script>

<template>
  <BaseDialog
    v-model:open="isOpen"
    :title="title"
    size="steps"
    is-form
    :is-busy="isBusy"
    @submit="emit('submit')"
    @keydown="onKeydown"
    @closed="emit('closed')"
  >
    <template #header="{ titleId }">
      <div class="step-header">
        <BaseIconButton
          v-if="step > 1"
          class="step-button"
          icon="arrow-left"
          :label="text('shared.steps.back')"
          :disabled="isBusy"
          @click="emit('back')"
        />
        <h2 :id="titleId" :class="$slots.heading ? 'visually-hidden' : 'dialog-title'"><AppText :text="title" /></h2>
        <div class="step-heading"><slot name="heading" /></div>
        <span class="step-position">
          <span aria-hidden="true">{{ step }} / {{ stepCount }}</span>
          <span class="visually-hidden"><AppText :text="text('shared.steps.position', { step, count: stepCount })" /></span>
        </span>
        <BaseIconButton class="step-button" icon="close" :label="text('common.close')" :disabled="isBusy" @click="isOpen = false" />
      </div>
    </template>
    <div class="step-content" :inert="isBusy"><slot /></div>
    <template #footer>
      <p v-if="keyHints.length > 0" class="key-hints">
        <span v-for="{ keys, label } in keyHints" :key="keys"
          ><kbd>{{ keys }}</kbd> <AppText :text="label"
        /></span>
      </p>
      <slot name="footer" />
    </template>
  </BaseDialog>
</template>
