<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import {
  BaseEmptyState,
  BaseErrorMessage,
  BaseRefreshButton,
  BaseSelect,
  BaseStatusMessage,
  BaseToolbar,
} from '#renderer/shared/ui/index.ts';
import type { FigmaFrame, FigmaLink, FigmaMockups } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { nameLink } from '../domain/mockups.ts';
import MockupFrame from './MockupFrame.vue';
import MockupList from './MockupList.vue';
import type { MockupsPanelHandle } from './handles.ts';

// The mockups of a Figma file, one at a time, beside the list of them all. The files show only when there is a choice. When
// a read fails, what was last read stays, with the reason above it.
const { links, link, mockups, frame, isLoading, error, failures, readAt, isReading } = defineProps<{
  links: readonly FigmaLink[] | undefined;
  link: FigmaLink | null;
  mockups: FigmaMockups | undefined;
  frame: FigmaFrame | undefined;
  isLoading: boolean;
  error: unknown;
  failures: number;
  readAt: number;
  isReading: boolean;
}>();
const emit = defineEmits<{
  chooseLink: [link: FigmaLink];
  showFrame: [frame: FigmaFrame];
  refresh: [];
  openInFigma: [frame: FigmaFrame];
}>();

const STEPS: Readonly<Partial<Record<string, number>>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

const render = useText();
const stage = useTemplateRef<HTMLElement>('stage');
const isFitted = shallowRef(true);
const files = computed(() => (links ?? []).map((candidate) => ({ value: nameLink(candidate), label: nameLink(candidate) })));
const file = computed({
  get: () => (link ? nameLink(link) : ''),
  set: (name) => {
    const chosen = links?.find((candidate) => nameLink(candidate) === name);
    if (chosen) emit('chooseLink', chosen);
  },
});
const index = computed(() => (frame ? (mockups?.frames.indexOf(frame) ?? -1) : -1));
const position = computed(() =>
  mockups && frame ? text('dri.mockups.position', { current: index.value + 1, total: mockups.frames.length }) : null,
);

// The focus goes to the mockup, so that the arrow keys go on from there.
function show(next: FigmaFrame | undefined): void {
  if (!next) return;
  emit('showFrame', next);
  focus();
}

function move(step: number): void {
  show(mockups?.frames[index.value + step]);
}

function moveWithKey(event: KeyboardEvent): void {
  const step = STEPS[event.key];
  if (step === undefined) return;
  event.preventDefault();
  move(step);
}

function focus(): void {
  stage.value?.focus();
}

defineExpose({ focus } satisfies MockupsPanelHandle);
</script>

<template>
  <div class="mockups-panel">
    <BaseToolbar :title="text('dri.mockups.title')">
      <BaseSelect v-if="files.length > 1" v-model="file" :options="files" :label="text('dri.mockups.fileLabel')" />
      <BaseStatusMessage class="mockup-position" :message="position" />
      <BaseRefreshButton :read-at="readAt" :is-reading="isReading" @click="emit('refresh')" />
    </BaseToolbar>
    <BaseErrorMessage :key="failures" :error="error" />
    <div class="mockups-body">
      <MockupList v-if="links?.length !== 0" :mockups="mockups" :frame="frame" @choose="show" />
      <div
        ref="stage"
        class="mockup-stage"
        role="region"
        tabindex="0"
        :aria-label="render(text('dri.mockups.title'))"
        @keydown="moveWithKey"
      >
        <BaseEmptyState v-if="links?.length === 0" :message="text('dri.mockups.noLink')" :hint="text('dri.mockups.noLinkHint')" />
        <MockupFrame
          v-else-if="mockups && frame"
          v-model:is-fitted="isFitted"
          :frame="frame"
          :has-previous="index > 0"
          :has-next="index < mockups.frames.length - 1"
          @move="move"
          @open-in-figma="emit('openInFigma', frame)"
          @click-mockup="focus"
        />
        <p v-else-if="isLoading" class="muted"><AppText :text="text('dri.mockups.loading')" /></p>
        <p v-else-if="mockups" class="muted"><AppText :text="text('dri.mockups.noFrame')" /></p>
      </div>
    </div>
  </div>
</template>
