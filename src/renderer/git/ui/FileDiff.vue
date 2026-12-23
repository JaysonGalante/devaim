<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import { type ReadFailure, describeLinesLeft, parseDiff } from '../domain/changes.ts';

// The diff of the file chosen, from its top each time another one is chosen. Only the lines that a new read changes are
// drawn again, so the text selected in the others stays selected.
const { path, diff, failure, isClean } = defineProps<{
  path: string | undefined;
  diff: string | undefined;
  failure: ReadFailure;
  isClean: boolean;
}>();

const render = useText();
const view = useTemplateRef<HTMLElement>('view');
const shown = computed(() => (diff === undefined ? { lines: [], left: 0 } : parseDiff(diff)));

watch(
  () => path,
  () => view.value?.scrollTo(0, 0),
  { flush: 'post' },
);
</script>

<template>
  <div class="file-diff">
    <BaseErrorMessage :key="failure.count" :error="failure.error" />
    <pre
      ref="view"
      class="diff-view"
      tabindex="0"
      role="region"
      :aria-label="render(text('projects.changes.diffLabel'))"
    ><span v-if="isClean" class="muted"><AppText :text="text('projects.changes.clean')" /></span><span v-for="(line, index) in shown.lines" :key="index" :class="`diff-${line.kind}`">{{ `${line.text}\n` }}</span><span v-if="shown.left > 0" class="diff-meta"><AppText :text="describeLinesLeft(shown.left)" /></span></pre>
  </div>
</template>
