<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseCheckbox, BaseErrorMessage, BasePill, BaseStatusMessage, useFocusFallback } from '#renderer/shared/ui/index.ts';
import { LanguageDot, useDiffHighlight } from '#renderer/shared/widgets/index.ts';
import type { CodeViewerTheme, DiffOfFile } from '#shared/contract';
import type { DiffLine } from '#shared/diff-lines.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import type { ReadFailure } from '../domain/changes.ts';
import type { FileComment } from '../domain/commented-files.ts';
import { describeLinesLeft, parseDiff } from '../domain/diff-lines.ts';
import { type CommentAction, describeCommentOutcome } from '../domain/review-comments.ts';
import DiffGrid from './DiffGrid.vue';
import FilePath from './FilePath.vue';

// The header stays while another file's diff grid starts at its top.
const { path, commit, diff, codeTheme, failure, message, comments, canComment, place, viewed } = defineProps<{
  path: string | undefined;
  // The short hash of the commit whose change shows. Undefined for the change of the whole branch, or one not committed yet.
  commit: string | undefined;
  diff: DiffOfFile | undefined;
  codeTheme: CodeViewerTheme;
  failure: ReadFailure;
  // What to say while no file is chosen.
  message: Text | null;
  comments: readonly FileComment[];
  // Whether its lines take a new comment.
  canComment: boolean;
  place?: number;
  viewed?: { marked: boolean; canToggle: boolean };
}>();
const emit = defineEmits<{ comment: [action: CommentAction]; viewed: [marked: boolean] }>();
defineSlots<{ stepper?(): unknown }>();

const render = useText();
const root = useTemplateRef<HTMLElement>('root');
const lines = computed<readonly DiffLine[]>(() => {
  if (diff === undefined) return [];
  const shown = parseDiff(diff.hunks);
  if (shown.left === 0) return shown.lines;
  return [...shown.lines, { kind: 'meta', text: render(describeLinesLeft(shown.left)), oldNumber: null, newNumber: null }];
});
const { languageName, tokens } = useDiffHighlight(
  () => path,
  () => diff?.wholeFile,
  () => lines.value,
);
// What a screen reader says of the last thing done to a comment.
const outcome = shallowRef<{ message: Text; count: number } | null>(null);
watch(
  () => place,
  () => {
    outcome.value = null;
  },
);

function act(action: CommentAction): void {
  const said = describeCommentOutcome(action.kind);
  if (said) outcome.value = { message: said, count: (outcome.value?.count ?? 0) + 1 };
  emit('comment', action);
}

// Once nothing is left of what had the focus, such as the last line, the keyboard goes on from the diff.
useFocusFallback(root, () => root.value);
</script>

<template>
  <div ref="root" class="file-diff" tabindex="-1">
    <div v-if="path !== undefined" class="diff-header">
      <p class="diff-file">
        <FilePath :path="path" :title="path" emphasize-name />
        <span v-if="commit">{{ ` · ${commit}` }}</span>
        <BasePill v-if="languageName !== null" class="language" :label="rawText(languageName)">
          <template #before><LanguageDot :language="languageName" /></template>
        </BasePill>
      </p>
      <div v-if="viewed || $slots.stepper" class="diff-controls">
        <BaseCheckbox
          v-if="viewed"
          class="viewed-control"
          :label="text('projects.changes.viewed')"
          :model-value="viewed.marked"
          :disabled="!viewed.canToggle"
          keep-focus-when-disabled
          @update:model-value="emit('viewed', $event)"
        />
        <slot name="stepper" />
      </div>
    </div>
    <BaseErrorMessage :key="failure.count" :error="failure.error" />
    <BaseStatusMessage :message="outcome?.message ?? null" :announcement="outcome?.count" is-visually-hidden />
    <template v-if="path !== undefined && diff !== undefined">
      <p v-if="lines.length === 0" class="diff-message"><AppText :text="text('projects.changes.noLine')" /></p>
      <DiffGrid
        v-if="lines.length > 0 || comments.length > 0"
        :key="place"
        :path="path"
        :lines="lines"
        :tokens="tokens"
        :code-theme="codeTheme"
        :comments="comments"
        :can-comment="canComment"
        @act="act"
      />
    </template>
    <p v-else-if="path === undefined && message" class="diff-message"><AppText :text="message" /></p>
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

.diff-header {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-1-5) var(--space-3);
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
}

.diff-file {
  display: flex;
  flex: 1 1 11rem;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  margin: 0;
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  white-space: pre;
}

.diff-file .file-path {
  min-width: min(100%, 8ch);
}

.diff-controls {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  max-width: 100%;
}

.viewed-control {
  flex: none;
  font-size: var(--font-size-sm);
}

// No taller than the path: the header has the same height for a file whose language devaim does not know.
.language {
  flex: none;
  margin: calc(-1 * var(--space-0-5)) 0 calc(-1 * var(--space-0-5)) var(--space-2);
  font-family: var(--font-ui);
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
</style>
