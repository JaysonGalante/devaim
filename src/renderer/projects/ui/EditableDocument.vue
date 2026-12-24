<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { BaseBanner, BaseButton, BaseErrorMessage, BaseStatusMessage, BaseToolbar } from '#renderer/shared/ui/index.ts';
import { MarkdownEditor, type MarkdownEditorHandle } from '#renderer/shared/widgets/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { EditableDocumentHandle } from './handles.ts';

// A document of a project that the user and the agent both write, on a page under a bar that says how it goes. When the
// agent wrote over a text that the user has to save, it asks which version to keep. Why something failed, such as an
// image that was not added, shows above the page.
const { title, label, placeholder, status, isVersionAsked, error, failures, resolveImageUrl, uploadImage } = defineProps<{
  title: Text;
  // The name of the text box.
  label: Text;
  placeholder: Text;
  status: Text;
  isVersionAsked: boolean;
  error: unknown;
  failures: number;
  resolveImageUrl: (source: string) => string;
  uploadImage: (file: File) => Promise<string>;
}>();
const emit = defineEmits<{ loadAgentVersion: []; keepMine: []; ready: [] }>();
// Null until the document is read.
const markdown = defineModel<string | null>({ required: true });

const editor = useTemplateRef<MarkdownEditorHandle>('editor');

defineExpose({
  flush: () => editor.value?.flush(),
  load: (version) => editor.value?.load(version),
  focus: () => editor.value?.focus(),
  readPlace: () => editor.value?.readPlace() ?? null,
  showPlace: (place) => editor.value?.showPlace(place),
} satisfies EditableDocumentHandle);
</script>

<template>
  <div class="doc-panel">
    <BaseToolbar :title="title"><BaseStatusMessage :message="status" /></BaseToolbar>
    <BaseBanner :message="isVersionAsked ? text('shared.markdown.agentChanged') : null">
      <template #actions>
        <BaseButton :label="text('shared.markdown.loadAgentVersion')" @click="emit('loadAgentVersion')" />
        <BaseButton :label="text('shared.markdown.keepMine')" variant="quiet" @click="emit('keepMine')" />
      </template>
    </BaseBanner>
    <BaseErrorMessage :key="failures" :error="error" />
    <div class="doc-scroll">
      <div class="doc-page doc-page-editable">
        <MarkdownEditor
          v-if="markdown !== null"
          ref="editor"
          v-model="markdown"
          :label="label"
          :placeholder="placeholder"
          :resolve-image-url="resolveImageUrl"
          :upload-image="uploadImage"
          @ready="emit('ready')"
        />
      </div>
    </div>
  </div>
</template>
