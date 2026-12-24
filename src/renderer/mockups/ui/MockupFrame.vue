<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton } from '#renderer/shared/ui/index.ts';
import type { FigmaFrame } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// A mockup, under a bar that goes to the one before or after it. In its actual size, it can be larger than its box: Tab gives
// the focus to the box, and the arrow keys then scroll it. A mouse scrolls it without that, so a click gives no focus to it.
const { frame, hasPrevious, hasNext } = defineProps<{ frame: FigmaFrame; hasPrevious: boolean; hasNext: boolean }>();
const emit = defineEmits<{ move: [step: number]; openInFigma: []; clickMockup: [] }>();
const isFitted = defineModel<boolean>('isFitted', { required: true });
</script>

<template>
  <div class="mockup-stage-header">
    <BaseButton
      label="←"
      variant="quiet"
      :disabled="!hasPrevious"
      :title="text('dri.mockups.previous')"
      :aria-label="text('dri.mockups.previous')"
      @click="emit('move', -1)"
    />
    <div class="mockup-title">
      <strong>{{ frame.name }}</strong>
      <span class="muted">{{ frame.pageName }}</span>
    </div>
    <BaseButton
      label="→"
      variant="quiet"
      :disabled="!hasNext"
      :title="text('dri.mockups.next')"
      :aria-label="text('dri.mockups.next')"
      @click="emit('move', 1)"
    />
    <BaseButton
      :label="isFitted ? text('dri.mockups.actualSize') : text('dri.mockups.fitToScreen')"
      variant="quiet"
      @click="isFitted = !isFitted"
    />
    <BaseButton :label="text('dri.mockups.openInFigma')" variant="quiet" @click="emit('openInFigma')" />
  </div>
  <div
    :key="frame.url"
    :class="['mockup-canvas', { 'is-fitted': isFitted }]"
    :tabindex="isFitted ? undefined : 0"
    role="group"
    :aria-label="isFitted ? undefined : frame.name"
    @keydown.up.down.left.right.stop
    @click="emit('clickMockup')"
  >
    <img
      v-if="frame.imageUrl"
      :src="frame.imageUrl"
      :alt="frame.name"
      :width="frame.width || undefined"
      :height="frame.height || undefined"
    />
    <p v-else class="muted"><AppText :text="text('dri.mockups.frameNotRendered')" /></p>
  </div>
</template>
