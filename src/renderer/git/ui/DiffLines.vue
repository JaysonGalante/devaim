<script setup lang="ts">
import { computed, nextTick, shallowRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseLinkButton } from '#renderer/shared/ui/index.ts';
import { useCodeColors } from '#renderer/shared/widgets/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import { findLineSign } from '#shared/diff-lines.ts';
import { text } from '#shared/i18n/text.ts';
import { countNumberDigits, describeHiddenLines, describeLineSign, describeLinesLeft, parseDiff } from '../domain/diff-lines.ts';

// The lines of a small diff, to read among other things. A long one shows its first lines until the user asks for the others. Long lines
// wrap, so nothing scrolls inside. The Changes tab shows a diff with DiffGrid, where the user comments on it.
const { path, diff, codeTheme } = defineProps<{ path: string; diff: string; codeTheme: CodeViewerTheme }>();

const FIRST_LINES = 16;

const render = useText();
const colors = useCodeColors(() => codeTheme);
const isWhole = shallowRef(false);
const parsed = computed(() => {
  const { lines, left } = parseDiff(diff);
  // The place of the first lines says nothing that their numbers do not.
  return { lines: lines[0]?.kind === 'hunk' ? lines.slice(1) : lines, left };
});
const hiddenCount = computed(() => Math.max(0, parsed.value.lines.length - FIRST_LINES));
const shownLines = computed(() => (isWhole.value ? parsed.value.lines : parsed.value.lines.slice(0, FIRST_LINES)));
// Once the lines above it go, the button could be far from what the user sees.
async function toggle({ currentTarget }: MouseEvent): Promise<void> {
  isWhole.value = !isWhole.value;
  await nextTick();
  if (!isWhole.value && currentTarget instanceof Element) currentTarget.scrollIntoView({ block: 'nearest' });
}

const numberWidth = computed(() => `${String(countNumberDigits(parsed.value.lines) + 2)}ch`);
</script>

<template>
  <div class="diff-block" :style="{ ...colors, '--diff-number-width': numberWidth }">
    <div role="table" :aria-label="render(text('projects.changes.diffLabel', { file: path }))">
      <div v-for="(line, index) in shownLines" :key="index" :class="['diff-line', `is-${line.kind}`]" role="row">
        <span class="diff-number" role="cell">{{ line.newNumber ?? line.oldNumber }}</span>
        <span class="diff-sign" role="cell" :aria-label="render(describeLineSign(line.kind) ?? '') || undefined">{{
          findLineSign(line.kind)
        }}</span>
        <span class="diff-text" role="cell">{{ line.text }}{{ '\n' }}</span>
      </div>
    </div>
    <p v-if="isWhole && parsed.left > 0" class="diff-note"><AppText :text="describeLinesLeft(parsed.left)" /></p>
    <p v-if="hiddenCount > 0" class="diff-note">
      <BaseLinkButton
        :label="isWhole ? text('projects.changes.showFewerLines') : describeHiddenLines(hiddenCount)"
        :aria-expanded="isWhole"
        @click="toggle"
      />
    </p>
  </div>
</template>

<style scoped lang="scss">
@use './diff-line' as *;

@include diff-line-colors;

.diff-block {
  background: var(--code-background);
  color: var(--code-text);
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  line-height: var(--line-height-relaxed);
}

.diff-line {
  display: flex;
  padding-right: var(--space-3);
}

.diff-number {
  width: var(--diff-number-width);
  text-align: right;
}

.diff-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

// It is a part of the window, not of the code.
.diff-note {
  margin: 0;
  padding: var(--space-1) var(--space-3);
  background: var(--bg-elevated);
  color: var(--text-muted);
  color-scheme: light dark;
  font-family: var(--font-ui);
}
</style>
