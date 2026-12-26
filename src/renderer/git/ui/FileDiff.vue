<script setup lang="ts">
import { computed, onBeforeUpdate, onUpdated, shallowRef, useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { ReadFailure } from '../domain/changes.ts';
import { type DiffLine, describeLineSign, describeLinesLeft, findLineSign, parseDiff } from '../domain/diff-lines.ts';

// The diff of the file chosen, a grid whose rows are its lines. The arrow keys, Page Up, Page Down, Home and End move
// between the lines. Only the lines that a new read changes are drawn again, so the text selected in the others stays
// selected. Its screen draws it anew for another file, which then starts at its top.
const { path, diff, failure, isClean } = defineProps<{
  path: string | undefined;
  diff: string | undefined;
  failure: ReadFailure;
  isClean: boolean;
}>();

// How far Page Up and Page Down move when the height of the lines is not known.
const DEFAULT_PAGE_LINES = 20;
const KEY_TARGETS: Partial<Record<string, (index: number, pageLines: number) => number>> = {
  ArrowDown: (index) => index + 1,
  ArrowUp: (index) => index - 1,
  PageDown: (index, pageLines) => index + pageLines,
  PageUp: (index, pageLines) => index - pageLines,
  Home: () => 0,
  End: () => Infinity,
};

const render = useText();
const root = useTemplateRef<HTMLElement>('root');
const view = useTemplateRef<HTMLElement>('view');
const lines = computed<readonly DiffLine[]>(() => {
  if (diff === undefined) return [];
  const shown = parseDiff(diff);
  if (shown.left === 0) return shown.lines;
  return [...shown.lines, { kind: 'meta', text: render(describeLinesLeft(shown.left)), oldNumber: null, newNumber: null }];
});
// The line that the Tab key goes to: the last one with the focus.
const lastFocused = shallowRef(0);
const current = computed(() => Math.min(lastFocused.value, lines.value.length - 1));

function listRows(): HTMLElement[] {
  return [...(view.value?.querySelectorAll<HTMLElement>('[role="row"]') ?? [])];
}

function countPageLines(row: HTMLElement): number {
  const count = Math.floor((view.value?.clientHeight ?? 0) / row.offsetHeight) - 1;
  return Number.isFinite(count) ? Math.max(1, count) : DEFAULT_PAGE_LINES;
}

function moveWithKey(event: KeyboardEvent, index: number): void {
  const findTarget = KEY_TARGETS[event.key];
  if (!findTarget || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  const rows = listRows();
  const target = findTarget(index, countPageLines(event.currentTarget as HTMLElement));
  const row = rows[Math.max(0, Math.min(target, rows.length - 1))];
  // The focus alone would put the line in the middle each time it goes out of view.
  row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// A new read can take away the line with the focus. The keyboard then goes on from the last line, or from the diff once it
// is empty.
let hadFocus = false;
onBeforeUpdate(() => {
  hadFocus = view.value?.contains(document.activeElement) ?? false;
});
onUpdated(() => {
  if (!hadFocus || document.activeElement !== document.body) return;
  (listRows()[current.value] ?? root.value)?.focus({ preventScroll: true });
});
</script>

<template>
  <div ref="root" class="file-diff" tabindex="-1">
    <p v-if="path !== undefined" class="diff-path" :title="path">
      <bdi dir="ltr">{{ path }}</bdi>
    </p>
    <BaseErrorMessage :key="failure.count" :error="failure.error" />
    <div
      v-if="path !== undefined && lines.length > 0"
      ref="view"
      class="diff-view"
      role="grid"
      :aria-label="render(text('projects.changes.diffLabel', { file: path }))"
    >
      <div class="diff-lines" role="rowgroup">
        <div
          v-for="(line, index) in lines"
          :key="index"
          v-memo="[line, index === current]"
          :class="['diff-line', `is-${line.kind}`]"
          role="row"
          :tabindex="index === current ? 0 : -1"
          @focus="lastFocused = index"
          @keydown="moveWithKey($event, index)"
        >
          <span class="diff-number" role="gridcell">{{ line.oldNumber }}</span>
          <span class="diff-number" role="gridcell">{{ line.newNumber }}</span>
          <span class="diff-sign" role="gridcell" :aria-label="render(describeLineSign(line.kind) ?? '') || undefined">{{
            findLineSign(line.kind)
          }}</span>
          <span class="diff-text" role="gridcell">{{ `${line.text}\n` }}</span>
        </div>
      </div>
    </div>
    <p v-else-if="path !== undefined && diff !== undefined" class="diff-message"><AppText :text="text('projects.changes.noLine')" /></p>
    <p v-else-if="isClean" class="diff-message"><AppText :text="text('projects.changes.clean')" /></p>
  </div>
</template>

<style scoped lang="scss">
.file-diff {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--bg-input);
}

.file-diff:focus {
  outline-offset: var(--focus-ring-offset-inset);
}

// A path too long shows its end, as in the list of files.
.diff-path {
  flex: none;
  margin: 0;
  padding: var(--space-1-5) var(--space-3);
  overflow: hidden;
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text-muted);
  direction: rtl;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

// Why the diff could not be read, in its box and its font.
.file-diff > .form-error {
  margin: 0;
  padding: var(--space-3) var(--space-3) 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  white-space: pre-wrap;
}

.diff-message {
  margin: 0;
  padding: var(--space-2-5) var(--space-3);
  color: var(--text-muted);
}

.diff-view {
  flex: 1;
  overflow: auto;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  line-height: var(--line-height-relaxed);
}

// As wide as the longest line, so the color of each line goes to the end.
.diff-lines {
  width: max-content;
  min-width: 100%;
}

.diff-line {
  display: flex;
  padding-right: var(--space-3);
  white-space: pre;
}

.diff-line:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}

.diff-number,
.diff-sign {
  flex: none;
  color: var(--text-muted);
  user-select: none;
}

.diff-number {
  width: 5ch;
  text-align: right;
}

.diff-sign {
  width: 3ch;
  text-align: center;
}

.is-added {
  background: color-mix(in srgb, var(--success) 14%, transparent);
}

.is-removed {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}

.is-added .diff-sign {
  color: var(--success);
}

.is-removed .diff-sign {
  color: var(--danger);
}

.is-hunk,
.is-meta {
  color: var(--text-muted);
}
</style>
