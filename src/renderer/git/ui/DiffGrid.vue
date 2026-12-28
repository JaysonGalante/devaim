<script setup lang="ts">
import { computed, nextTick, shallowRef, useId, useTemplateRef } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseIconButton } from '#renderer/shared/ui/index.ts';
import { CodeTokens, type HighlightedLine, useCodeColors } from '#renderer/shared/widgets/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import { type DiffLine, findLineSign } from '#shared/diff-lines.ts';
import { UnreachableCaseError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { type FileComment, placeComments } from '../domain/commented-files.ts';
import { createLineFinder, isCommentable, readCommentedLine } from '../domain/commented-line.ts';
import { countNumberDigits, describeLineSign } from '../domain/diff-lines.ts';
import { type CommentAction, isAdded, isReady } from '../domain/review-comments.ts';
import DiffComment from './DiffComment.vue';
import { useLineFocus } from './use-line-focus.ts';
import { useSteadyComment } from './use-steady-comment.ts';

// The lines of a diff in the colors of the code, with the comments of the user under them. Only the lines that a new read changes are
// drawn again, so the text selected in the others stays selected.
//
// The comments follow the lines in the page, and `order` shows each under its line. So the editor of a comment never moves
// in the page as lines come and go: the user goes on writing. `reading-flow` gives the Tab key and the screen readers the
// order that shows.
const { path, lines, tokens, codeTheme, comments, canComment } = defineProps<{
  path: string;
  lines: readonly DiffLine[];
  // Those of each line, by its index. A line without tokens shows as plain text, such as until its language is loaded.
  tokens: ReadonlyArray<HighlightedLine | undefined>;
  // Null while the code follows the theme of the window.
  codeTheme: CodeViewerTheme | null;
  comments: readonly FileComment[];
  // Whether the lines take a new comment. Those already there can always be changed.
  canComment: boolean;
}>();
const emit = defineEmits<{ act: [action: CommentAction] }>();

const render = useText();
const id = useId();
const colors = useCodeColors(() => codeTheme);
const view = useTemplateRef<HTMLElement>('view');
const numberWidth = computed(() => `${String(countNumberDigits(lines) + 2)}ch`);
const { current, focusLine, onLineFocus, onLineKeydown } = useLineFocus(view, () => lines.length);
useSteadyComment(view);
const hovered = shallowRef<number | null>(null);

const findLine = computed(() => createLineFinder(lines));
const placed = computed(() => placeComments(comments, findLine.value));
// The lines that have a comment, from top to bottom. The place of a line, or of a comment, is how many are above it.
const commentedLines = computed(() => {
  const indexes = placed.value.flatMap(({ lineIndex }) => (lineIndex === null ? [] : [lineIndex]));
  return [...new Set(indexes)].sort((one, other) => one - other);
});
const linePlaces = computed(() => lines.map((_, index) => findPlace(index)));

function findPlace(lineIndex: number): number {
  return commentedLines.value.filter((index) => index < lineIndex).length;
}

const buildTextId = (commentId: string) => `${id}-${commentId}`;

// What a screen reader adds to a line: the ids of the comments on it.
const lineDescriptions = computed(() => {
  const descriptions = new Map<number | null, string>();
  for (const { comment, lineIndex } of placed.value.filter((candidate) => isReady(candidate.comment))) {
    descriptions.set(lineIndex, [descriptions.get(lineIndex), buildTextId(comment.id)].filter(Boolean).join(' '));
  }
  return descriptions;
});

function onPointerOver({ target }: PointerEvent): void {
  const line = target instanceof Element ? target.closest<HTMLElement>('[data-line]') : null;
  hovered.value = line ? Number(line.dataset.line) : null;
}

// Opens an editor under a line, or goes back to the new comment already open there.
function open(lineIndex: number): void {
  const opened = placed.value.find((candidate) => candidate.lineIndex === lineIndex && !isAdded(candidate.comment));
  const line = readCommentedLine(lines, lineIndex);
  if (opened) focusEditor(opened.comment.id);
  else if (line && canComment) act({ kind: 'open', id: crypto.randomUUID(), line });
}

// Does what the user asks for. The keyboard follows: into the editor that opens, and back to the line of a comment.
function act(action: CommentAction): void {
  const lineIndex = placed.value.find(({ comment }) => comment.id === action.id)?.lineIndex ?? current.value;
  emit('act', action);
  switch (action.kind) {
    case 'write':
      break;
    case 'open':
    case 'edit':
      void nextTick(() => {
        focusEditor(action.id);
      });
      break;
    case 'cancel':
    case 'save':
    case 'delete':
      void nextTick(() => {
        focusLine(lineIndex);
      });
      break;
    default:
      throw new UnreachableCaseError(action);
  }
}

function focusEditor(commentId: string): void {
  const row = view.value?.querySelector<HTMLElement>(`[data-comment="${commentId}"]`);
  row?.querySelector('textarea')?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: 'nearest' });
}
</script>

<template>
  <div
    ref="view"
    class="diff-view"
    :style="colors"
    role="grid"
    :aria-label="render(text('projects.changes.diffLabel', { file: path }))"
    :aria-description="canComment ? render(text('projects.changes.commentHint')) : undefined"
  >
    <div class="diff-port" role="rowgroup">
      <div class="diff-lines" :style="{ '--diff-number-width': numberWidth }" @pointerover="onPointerOver" @pointerleave="hovered = null">
        <div
          v-for="(line, index) in lines"
          :key="index"
          v-memo="[line, tokens[index], index === current, index === hovered, linePlaces[index], lineDescriptions.get(index), canComment]"
          :class="['diff-line', `is-${line.kind}`]"
          role="row"
          :data-line="index"
          :style="{ order: linePlaces[index] || undefined }"
          :tabindex="index === current ? 0 : -1"
          :aria-describedby="lineDescriptions.get(index)"
          @focus="onLineFocus(index)"
          @keydown="onLineKeydown($event, index)"
          @keydown.enter.self.exact.prevent="open(index)"
        >
          <span class="diff-number" role="gridcell">{{ line.oldNumber }}</span>
          <span class="diff-number" role="gridcell">{{ line.newNumber }}</span>
          <span class="diff-sign" role="gridcell" :aria-label="render(describeLineSign(line.kind) ?? '') || undefined">{{
            findLineSign(line.kind)
          }}</span>
          <span class="diff-text" role="gridcell"
            ><CodeTokens :tokens="tokens[index] ?? [{ text: line.text, key: null }]" />{{ '\n' }}</span
          >
          <span v-if="canComment && isCommentable(line) && (index === current || index === hovered)" class="comment-cell" role="gridcell">
            <BaseIconButton
              icon="plus"
              size="small"
              variant="primary"
              :label="text('projects.changes.commentLine')"
              :tabindex="index === current ? 0 : -1"
              @click="open(index)"
            />
          </span>
        </div>
        <div
          v-for="{ comment, lineIndex } in placed"
          :key="comment.id"
          class="comment-row"
          role="row"
          :data-comment="comment.id"
          :style="{ order: lineIndex === null ? -1 : findPlace(lineIndex) }"
        >
          <div role="gridcell" :aria-colspan="4">
            <DiffComment
              :comment="comment"
              :line="lineIndex === null ? undefined : lines[lineIndex]"
              :text-id="buildTextId(comment.id)"
              @act="act"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.diff-view {
  flex: 1;
  overflow: auto;
  background: var(--code-background);
  color: var(--code-text);
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  line-height: var(--line-height-relaxed);
}

// What the view shows at once, without its scroll bar: the width that the comments take.
.diff-port {
  container-type: inline-size;
}

// As wide as the longest line, so the color of each line goes to the end. The column of the numbers is under the lines: the tint of
// a line shows over it too.
.diff-lines {
  display: flex;
  flex-direction: column;
  width: max-content;
  min-width: 100%;
  background: linear-gradient(to right, var(--code-gutter) calc(2 * var(--diff-number-width)), transparent 0);
  reading-flow: flex-visual;
}

// The code can be light in a dark window: the ring of the focus follows the code, on the line and on its button.
.diff-line {
  --focus-ring-color: var(--code-focus-ring);

  display: flex;
  padding-right: var(--space-3);
  white-space: pre;
}

// Over the color of a line added or removed, which stays.
.diff-line:hover,
.diff-line:focus-visible {
  background-image: linear-gradient(var(--code-line), var(--code-line));
}

.diff-line:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}

.diff-number,
.diff-sign {
  flex: none;
  color: var(--code-gutter-text);
  user-select: none;
}

.diff-number {
  width: var(--diff-number-width);
  text-align: right;
}

.diff-sign {
  width: 3ch;
  text-align: center;
}

.is-added {
  background-color: var(--code-added);
}

.is-removed {
  background-color: var(--code-removed);
}

.is-added .diff-sign {
  color: var(--code-added-sign);
}

.is-removed .diff-sign {
  color: var(--code-removed-sign);
}

.is-hunk {
  background-color: var(--code-hunk);
  color: var(--code-hunk-text);
}

.is-meta {
  color: var(--code-gutter-text);
}

// The button to comment on a line covers its sign, and takes no room. It stays in view when the diff scrolls to the side.
.comment-cell {
  position: sticky;
  left: calc(2 * var(--diff-number-width));
  display: flex;
  flex: none;
  align-items: center;
  align-self: center;
  order: -1;
  width: var(--target-size-min);
  height: 0;
  margin-right: calc(-1 * var(--target-size-min));
  opacity: 0;
  user-select: none;
}

.diff-line:hover .comment-cell,
.diff-line:focus-visible .comment-cell,
.comment-cell:focus-within {
  opacity: 1;
}

// As wide as the view, however long the lines are, and in line with their text. It is a part of the window, not of the code.
.comment-row {
  position: sticky;
  left: 0;
  box-sizing: border-box;
  width: 100cqw;
  padding: var(--space-1-5) var(--space-2-5) var(--space-2) calc(2 * var(--diff-number-width));
  color: var(--text);
  color-scheme: light dark;
}

// In a narrow window, the numbers of the lines would leave no room for the words.
@container (max-width: 320px) {
  .comment-row {
    padding-left: var(--space-2-5);
  }
}
</style>
