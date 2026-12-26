<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import type { IconName } from '../icons.ts';
import type { ButtonHandle } from './buttons.ts';

// A pill that shows a value, such as the branch of a new project, and opens the panel that changes it. The screen draws the
// panel, whose id is panelId, while isOpen. The pill reports its click. ariaLabel says what the value is, and holds it, as
// for BaseButton. A problem takes the place of the icon, and describes the pill: the value needs the user, even while its
// panel is closed. A quiet one has no frame, such as one that opens what is rarely changed.
const {
  label,
  ariaLabel,
  icon,
  panelId,
  isOpen,
  problem = null,
  isQuiet,
} = defineProps<{
  label: Text | string;
  ariaLabel?: Text | string;
  icon?: IconName;
  panelId: string;
  isOpen: boolean;
  problem?: Text | null;
  isQuiet?: boolean;
}>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const render = useText();
const problemId = `${useId()}-problem`;
const shownIcon = computed((): IconName | undefined => (problem ? 'warning' : icon));
const button = useTemplateRef<HTMLButtonElement>('button');

defineExpose({
  focus: (options) => {
    button.value?.focus(options);
  },
} satisfies ButtonHandle);
</script>

<template>
  <button
    ref="button"
    :class="['disclosure-pill', { 'is-quiet': isQuiet, 'has-problem': problem }]"
    type="button"
    :aria-label="ariaLabel === undefined ? undefined : render(ariaLabel)"
    :aria-expanded="isOpen"
    :aria-controls="isOpen ? panelId : undefined"
    :aria-describedby="problem ? problemId : undefined"
    @click="emit('click', $event)"
  >
    <BaseIcon v-if="shownIcon" :name="shownIcon" />
    <span class="disclosure-pill-label"><AppText :text="label" /></span>
    <BaseIcon name="chevron" class="disclosure-chevron" />
    <span v-if="problem" :id="problemId" hidden><AppText :text="problem" /></span>
  </button>
</template>
