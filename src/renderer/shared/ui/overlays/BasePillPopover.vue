<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';
import BaseDisclosurePill from '../actions/BaseDisclosurePill.vue';
import type { IconName } from '../icons.ts';
import { usePopover } from './use-popover.ts';

// A BaseDisclosurePill whose panel floats over the window, for a place where the content must not move, such as the header of a
// project. label, ariaLabel, icon and problem are those of the pill, whose tooltip gives a value too long for it. The panel is a
// dialog named by panelLabel, which leaves the window in reach. Its content is created each time it opens, and its first field
// takes the focus. It stays open while the user changes its fields. It closes as usePopover() says, and has the limits of
// BasePopover: no BaseMenu nor BaseDialog in it, and it is in no BaseDialog.
const {
  label,
  ariaLabel,
  icon,
  panelLabel,
  problem = null,
} = defineProps<{
  label: Text | string;
  ariaLabel?: Text | string;
  icon?: IconName;
  panelLabel: Text | string;
  problem?: Text | null;
}>();
defineSlots<{ default(): unknown }>();

const render = useText();
const panelId = useId();
const root = useTemplateRef<HTMLDivElement>('root');
const pill = useTemplateRef<InstanceType<typeof BaseDisclosurePill>>('pill');
const button = computed(() => (pill.value ? (pill.value.$el as HTMLButtonElement) : null));
const panel = useTemplateRef<HTMLDivElement>('panel');

const { isOpen, toggle, closeOnEscape, followFocus } = usePopover(
  { root, button, panel },
  {
    opened: () => {
      panel.value?.querySelector<HTMLElement>('input, select')?.focus();
    },
  },
);
</script>

<template>
  <div ref="root" class="popover-root" @focusout="followFocus" @keydown="closeOnEscape">
    <BaseDisclosurePill
      ref="pill"
      :label="label"
      :aria-label="ariaLabel"
      :icon="icon"
      :panel-id="panelId"
      :is-open="isOpen"
      :problem="problem"
      :title="render(ariaLabel ?? label)"
      aria-haspopup="dialog"
      @click="toggle"
    />
    <!-- Focusable, so that a press between its fields leaves the focus in it, and it stays open. -->
    <div v-if="isOpen" :id="panelId" ref="panel" class="popover pill-popover" role="dialog" :aria-label="render(panelLabel)" tabindex="-1">
      <slot />
    </div>
  </div>
</template>
