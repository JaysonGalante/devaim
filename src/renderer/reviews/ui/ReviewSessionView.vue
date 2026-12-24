<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import { type FocusableControl, TerminalView, type TerminalViewHandle } from '#renderer/shared/widgets/index.ts';
import { useReviewSession } from '../application/use-review-session.ts';
import type { SessionState } from '../domain/review-list.ts';
import type { ReviewSessionHandle } from './handles.ts';

// The session of a review, in a terminal that goes on while the user looks at something else.
const { projectId, reviewId, findPreviousControl } = defineProps<{
  projectId: string;
  reviewId: string;
  // Where Ctrl+Shift+Tab leaves the terminal to.
  findPreviousControl: () => FocusableControl | undefined;
}>();
const emit = defineEmits<{ stateChange: [state: SessionState] }>();

const screen = useTemplateRef<TerminalViewHandle>('screen');
const { state, status, run, restart, input, resize } = useReviewSession(projectId, reviewId, screen);

watch(state, (next) => {
  emit('stateChange', next);
});

defineExpose({ run, focus: () => screen.value?.focus() } satisfies ReviewSessionHandle);
</script>

<template>
  <TerminalView
    ref="screen"
    :status="status"
    :find-previous-control="findPreviousControl"
    @input="input"
    @resize="resize"
    @restart="restart"
  />
</template>
