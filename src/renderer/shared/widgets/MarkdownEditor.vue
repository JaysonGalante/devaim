<script setup lang="ts">
import type { Crepe } from '@milkdown/crepe';
import type { ListenerManager } from '@milkdown/kit/plugin/listener';
import { replaceAll } from '@milkdown/kit/utils';
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../i18n/index.ts';
import { followCodeBlockTheme } from './code-block-theme.ts';
import { createCrepe } from './crepe.ts';
import type { MarkdownEditorHandle } from './handles.ts';

// The Milkdown editor of a Markdown document, bound with v-model to its Markdown; the label names its text box. The
// label, the placeholder and the image functions are read once, when Milkdown is created.
// Milkdown writes Markdown its own way: the editor reports the changes of the user only, never its rewrite of the
// Markdown it is given, so a screen that compares the model with its saved file sees a change once the user makes one.
// A new model from outside, such as the file that an agent changed, replaces the content. Milkdown reports a change a
// moment after the user makes it: flush() reports it at once, as a screen does before it saves, and as the editor does
// before it goes. It reports ready once drawn, as Milkdown draws itself asynchronously.
const { label, placeholder, resolveImageUrl, uploadImage } = defineProps<{
  label: Text | string;
  placeholder: Text | string;
  resolveImageUrl?: (source: string) => string;
  uploadImage?: (file: File) => Promise<string>;
}>();
const emit = defineEmits<{ ready: [] }>();
const markdown = defineModel<string>({ required: true });

const render = useText();
const root = useTemplateRef<HTMLDivElement>('root');
let crepe: Crepe | null = null;
let listener: ListenerManager | null = null;
let stopFollowingTheme: (() => void) | null = null;
let isUnmounted = false;
// The Markdown of the editor, as Milkdown last wrote it: Milkdown reporting it again is no change of the user.
let editorMarkdown = '';

onMounted(async () => {
  if (!root.value) return;
  const initialMarkdown = markdown.value;
  const editor = createCrepe({ root: root.value, markdown: initialMarkdown, placeholder, label, render, resolveImageUrl, uploadImage });
  editor.on((manager) => {
    listener = manager;
    manager.markdownUpdated((_context, updated) => {
      report(updated);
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
  if (markdown.value !== initialMarkdown) replace(markdown.value);
  emit('ready');
});

watch(markdown, (value) => {
  if (value !== editorMarkdown) replace(value);
});

onBeforeUnmount(() => {
  isUnmounted = true;
  flush();
  stopFollowingTheme?.();
  void crepe?.destroy();
});

function report(updated: string): void {
  if (updated === editorMarkdown) return;
  editorMarkdown = updated;
  markdown.value = updated;
}

function replace(value: string): void {
  if (!crepe) return;
  crepe.editor.action(replaceAll(value));
  editorMarkdown = crepe.getMarkdown();
}

function flush(): void {
  listener?.flush();
}

defineExpose({ flush } satisfies MarkdownEditorHandle);
</script>

<template>
  <div ref="root" class="doc-editor-root" />
</template>
