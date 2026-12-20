<script setup lang="ts">
import { useSetting } from '#renderer/settings/index.ts';
import { useMemories } from '../application/use-memories.ts';
import MemoriesSection from './MemoriesSection.vue';

// Settings → Memories, on the memories, which the settings view reads again each time it shows the section, and on the
// switch that shares them with the agents, which the settings hold. The settings are seeded when the window starts.
const {
  list,
  readError,
  readFailures,
  selectedFileName,
  editor,
  content,
  isSaving,
  isDeleting,
  isCreating,
  open,
  showNewMemoryForm,
  create,
  save,
  deleteOpenMemory,
} = useMemories();
const { value: isShared, error: shareError, change: changeShared } = useSetting('shareMemoriesWithAgents');
</script>

<template>
  <MemoriesSection
    v-if="isShared !== undefined"
    v-model:content="content"
    :list="list"
    :read-error="readError"
    :read-failures="readFailures"
    :selected-file-name="selectedFileName"
    :editor="editor"
    :is-saving="isSaving"
    :is-deleting="isDeleting"
    :is-creating="isCreating"
    :is-shared="isShared"
    :share-error="shareError"
    @update:is-shared="changeShared"
    @open="open"
    @new-memory="showNewMemoryForm"
    @create="create"
    @save="save"
    @delete="deleteOpenMemory"
  />
</template>
