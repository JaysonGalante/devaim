<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';

// Two panes side by side, the start and end slots, split by a divider. v-model holds the share of the start pane: the
// panes show it between 25 % and 75 %, and a share that is not a number as 50 %. The primary pointer drags the divider,
// and the left and right arrow keys move it by 2 %. resized reports the share once a move ends, for the screen to keep it.
const emit = defineEmits<{ resized: [ratio: number] }>();
defineSlots<{ start(): unknown; end(): unknown }>();
const ratio = defineModel<number>({ required: true });

const MIN_RATIO = 0.25;
const MAX_RATIO = 0.75;
const DEFAULT_RATIO = 0.5;
const KEYBOARD_STEP = 0.02;
const KEYBOARD_STEPS: Partial<Record<string, number>> = { ArrowLeft: -KEYBOARD_STEP, ArrowRight: KEYBOARD_STEP };
const END_EVENTS = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;

const render = useText();
const panes = useTemplateRef<HTMLDivElement>('panes');
const divider = useTemplateRef<HTMLDivElement>('divider');
const shownRatio = computed(() => (Number.isFinite(ratio.value) ? clamp(ratio.value) : DEFAULT_RATIO));

function clamp(value: number): number {
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, value));
}

function startDrag(event: PointerEvent): void {
  const target = divider.value;
  if (!target || !event.isPrimary || event.button !== 0) return;
  target.setPointerCapture(event.pointerId);
  let lastRatio = shownRatio.value;
  const follow = (move: PointerEvent) => {
    const bounds = panes.value?.getBoundingClientRect();
    if (!bounds || bounds.width === 0) return;
    lastRatio = clamp((move.clientX - bounds.left) / bounds.width);
    ratio.value = lastRatio;
  };
  const end = () => {
    target.removeEventListener('pointermove', follow);
    for (const type of END_EVENTS) target.removeEventListener(type, end);
    emit('resized', lastRatio);
  };
  target.addEventListener('pointermove', follow);
  for (const type of END_EVENTS) target.addEventListener(type, end);
}

function moveWithKey(event: KeyboardEvent): void {
  const step = KEYBOARD_STEPS[event.key];
  if (step === undefined) return;
  event.preventDefault();
  const nextRatio = clamp(shownRatio.value + step);
  ratio.value = nextRatio;
  emit('resized', nextRatio);
}
</script>

<template>
  <div ref="panes" class="split-panes" :style="{ '--split-ratio': String(shownRatio) }">
    <div class="split-pane"><slot name="start" /></div>
    <div
      ref="divider"
      class="split-divider"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      :aria-label="render(text('shared.splitPanes.resizeLabel'))"
      :aria-valuenow="Math.round(shownRatio * 100)"
      :aria-valuemin="MIN_RATIO * 100"
      :aria-valuemax="MAX_RATIO * 100"
      @pointerdown="startDrag"
      @keydown="moveWithKey"
    ></div>
    <div class="split-pane"><slot name="end" /></div>
  </div>
</template>
