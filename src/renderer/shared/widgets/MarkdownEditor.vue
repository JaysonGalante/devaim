<script setup lang="ts">
import type { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { Selection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../i18n/index.ts';
import { followCodeBlockTheme } from './code-block-theme.ts';
import { createCrepe } from './crepe.ts';
import type { MarkdownEditorHandle } from './handles.ts';
import { type MarkdownPlace, readMarkdownPlace, showMarkdownPlace } from './markdown-place.ts';

// The Milkdown editor of a Markdown document, bound with v-model to its Markdown; the label names its text box. The
// label, the placeholder and the image functions are read once, when Milkdown is created.
// The editor reports the changes of the user only, never a rewrite of the Markdown it is given. So a screen that compares
// the model with its saved file sees a change once the user makes one. The blocks that the user leaves alone keep their
// Markdown as it is; Milkdown writes the others its own way.
// A new model from outside, such as the file that an agent changed, changes only what differs. The cursor, the selection
// and the scroll stay in the rest. An undo takes back only what the user did, and what load() replaced, such as with a
// version that the user chose. The editor reports a change a moment after the user makes it. flush() reports it at once,
// as a screen does before it saves, and as the editor does before it goes. It reports ready once drawn, as Milkdown draws
// itself asynchronously.
const { label, placeholder, resolveImageUrl, uploadImage } = defineProps<{
  label: Text | string;
  placeholder: Text | string;
  resolveImageUrl?: (source: string) => string;
  uploadImage?: (file: File) => Promise<string>;
}>();
const emit = defineEmits<{ ready: [] }>();
const markdown = defineModel<string>({ required: true });

// How long after the last change it is reported: writing the Markdown of a long document at each key would be slow.
const REPORT_DELAY_MS = 200;

const render = useText();
const root = useTemplateRef<HTMLDivElement>('root');
let crepe: Crepe | null = null;
let stopFollowingTheme: (() => void) | null = null;
let isUnmounted = false;
let reportTimer: ReturnType<typeof setTimeout> | undefined;
// The Markdown of the editor, as Milkdown last wrote it: the same Markdown again is no change of the user.
let editorMarkdown = '';

onMounted(async () => {
  if (!root.value) return;
  const initialMarkdown = markdown.value;
  const editor = createCrepe({
    root: root.value,
    markdown: initialMarkdown,
    placeholder,
    label,
    render,
    resolveImageUrl,
    uploadImage,
    isSourceKept: true,
  });
  // Not markdownUpdated: it compares with the document as it was before the last change that cannot be undone. So it would
  // not report that the user takes this change back by hand.
  editor.on((listener) => {
    listener.stateUpdated((_context, state, previousState) => {
      if (state.doc !== previousState.doc) reportSoon();
    });
  });
  await editor.create();
  if (isUnmounted) {
    await editor.destroy();
    return;
  }
  crepe = editor;
  editorMarkdown = editor.getMarkdown();
  stopFollowingTheme = followCodeBlockTheme(editor);
  if (markdown.value !== initialMarkdown) replace(markdown.value, { isUndoable: false });
  emit('ready');
});

watch(markdown, (value) => {
  if (value !== editorMarkdown) replace(value, { isUndoable: false });
});

onBeforeUnmount(() => {
  flush();
  isUnmounted = true;
  stopFollowingTheme?.();
  void crepe?.destroy();
  crepe = null;
});

function reportSoon(): void {
  clearTimeout(reportTimer);
  reportTimer = setTimeout(flush, REPORT_DELAY_MS);
}

function flush(): void {
  clearTimeout(reportTimer);
  if (!crepe) return;
  const updated = crepe.getMarkdown();
  if (updated === editorMarkdown) return;
  editorMarkdown = updated;
  markdown.value = updated;
}

function replace(value: string, { isUndoable }: { isUndoable: boolean }): void {
  if (!crepe) return;
  // Milkdown gives each heading an id of its own, which the Markdown does not hold. It would also wait for the end of a
  // word that the user composes, such as in Japanese. Meanwhile, the screen would take the old text for the new one.
  crepe.setMarkdown(value, { addToHistory: isUndoable, ignoreAttrs: { heading: ['id'] }, deferWhileComposing: false });
  editorMarkdown = crepe.getMarkdown();
}

const findView = () => crepe?.editor.action((context) => context.get(editorViewCtx));

// The blocks of the document, without what Milkdown draws between them, such as its cursor.
function listBlocks(view: EditorView): Element[] {
  const blocks: Element[] = [];
  view.state.doc.forEach((_node, position) => {
    const block = view.nodeDOM(position);
    if (block instanceof Element) blocks.push(block);
  });
  return blocks;
}

function showPlace(place: MarkdownPlace): void {
  const view = findView();
  const block = view && showMarkdownPlace(listBlocks(view), place);
  if (!block) return;
  // The cursor goes there too. The page would else scroll back to it, at the start, once the keyboard reaches the text. It
  // goes to a text: an image at that place would be selected as a whole, and the next key would replace it.
  const { doc, tr } = view.state;
  const start = doc.resolve(view.posAtDOM(block, 0));
  const cursor = Selection.findFrom(start, 1, true) ?? Selection.findFrom(start, -1, true);
  if (cursor) view.dispatch(tr.setSelection(cursor));
}

defineExpose({
  flush,
  load: (value) => {
    replace(value, { isUndoable: true });
  },
  focus: () => {
    findView()?.focus();
  },
  readPlace: () => {
    const view = findView();
    return view ? readMarkdownPlace(listBlocks(view)) : null;
  },
  showPlace,
} satisfies MarkdownEditorHandle);
</script>

<template>
  <div ref="root" class="doc-editor-root" />
</template>
