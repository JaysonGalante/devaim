<script setup lang="ts">
import { computed } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { CodeTokens, useCodeColors, useDiffHighlight } from '#renderer/shared/widgets/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import { findLineSign, readDiffLines } from '#shared/diff-lines.ts';
import { text } from '#shared/i18n/text.ts';
import type { CodeSample } from '../domain/samples.ts';
import SamplePicker from './SamplePicker.vue';

// A small change in the colors of a theme, as Changes would show it, and the choice of its language.
const { theme, sample } = defineProps<{
  // Null for the theme of devaim that goes with the theme of the window.
  theme: CodeViewerTheme | null;
  sample: CodeSample;
}>();
const emit = defineEmits<{ chooseSample: [id: string] }>();

const render = useText();
const lines = computed(() => [...readDiffLines(sample.diff)]);
const colors = useCodeColors(() => theme);
const { tokens } = useDiffHighlight(
  () => sample.path,
  () => sample.diff,
  () => lines.value,
);
</script>

<template>
  <section class="theme-preview" :aria-label="render(text('settings.codeThemes.preview'))">
    <div class="preview-bar">
      <span class="muted"><AppText :text="text('settings.codeThemes.preview')" /></span>
      <SamplePicker :chosen="sample" @choose="emit('chooseSample', $event)" />
    </div>
    <!-- A long line scrolls sideways: the keyboard needs the focus here for it. -->
    <div class="preview-code" :style="colors" tabindex="0" role="group" :aria-label="sample.name">
      <div v-for="(line, index) in lines" :key="index" :class="['preview-line', `is-${line.kind}`]">
        <span class="preview-sign">{{ findLineSign(line.kind) }}</span>
        <span><CodeTokens :tokens="tokens[index] ?? [{ text: line.text, key: null }]" /></span>
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
.theme-preview {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}

.preview-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-1-5) var(--space-2) var(--space-1-5) var(--space-3);
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
}

// As tall as the longest sample and a scroll bar, so that nothing under it moves from one to another. A test limits the samples.
.preview-code {
  --focus-ring-color: var(--code-focus-ring);

  min-height: calc(11lh + var(--space-4));
  overflow-x: auto;
  background: var(--code-background);
  color: var(--code-text);
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  line-height: var(--line-height-relaxed);
}

.preview-code:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}

.preview-line {
  display: flex;
  width: max-content;
  min-width: 100%;
  min-height: calc(1em * var(--line-height-relaxed));
  white-space: pre;
}

.preview-sign {
  flex: none;
  width: 3ch;
  text-align: center;
}

.is-added {
  background: var(--code-added);
}

.is-added .preview-sign {
  color: var(--code-added-sign);
}

.is-removed {
  background: var(--code-removed);
}

.is-removed .preview-sign {
  color: var(--code-removed-sign);
}

.is-hunk {
  background: var(--code-hunk);
  color: var(--code-hunk-text);
}
</style>
