<script setup lang="ts">
import { useId, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import type { IconName } from '../icons.ts';
import type { PopoverHandle } from './overlays.ts';
import { usePopover } from './use-popover.ts';

// An icon button that opens a panel under it, or over it when the panel does not fit, such as the bell of the
// notifications. The label names the button and is its tooltip. The count shows on its corner unless it is 0, for the
// eyes only: the label says it too. The panel is a dialog named by its title, which leaves the window in reach. Its
// actions slot goes beside the title. Its content is created each time it opens.
// It opens and closes as usePopover() says. Escape gives the focus back to the button, as close() of the template ref does while
// the panel is open.
// It holds no BaseMenu and no BaseDialog, which take the focus out of it, and it does not open from inside a BaseDialog,
// which the same Escape would close.
const { icon, label, title, count = 0 } = defineProps<{ icon: IconName; label: Text | string; title: Text | string; count?: number }>();
const emit = defineEmits<{ opened: []; closed: [] }>();
defineSlots<{ default(): unknown; actions?(): unknown }>();

const render = useText();
const titleId = useId();
const root = useTemplateRef<HTMLDivElement>('root');
const button = useTemplateRef<HTMLButtonElement>('button');
const panel = useTemplateRef<HTMLDivElement>('panel');

const { isOpen, toggle, close, closeOnEscape, followFocus } = usePopover(
  { root, button, panel },
  {
    opened: () => {
      emit('opened');
    },
    closed: () => {
      emit('closed');
    },
  },
);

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
