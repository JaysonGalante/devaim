<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import {
  BaseButton,
  BaseErrorMessage,
  BaseHint,
  BasePill,
  BaseSectionHeader,
  BaseStatusMessage,
  BaseSwitch,
  BaseTextInput,
} from '#renderer/shared/ui/index.ts';
import type { MemoryList, MemorySummary, NewMemory } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { type MemoryEditorState, describeMemoryTitle, findMemories } from '../domain/memories.ts';
import MemoryEditor from './MemoryEditor.vue';

// Settings → Memories: the switch that shares the memories with the agents, the folder of the memories, the memories
// found by a search over their title and their description, the last changed first, and the editor of the memory
// open. A read that failed shows in place of the memories, until a read succeeds, and a screen reader hears each failed
// read; the list is empty until the first read answers. A switch that cannot be saved turns back, and the line under it says why.
const { list, readError, readFailures, selectedFileName, editor, isSaving, isDeleting, isCreating, shareError } = defineProps<{
  list: MemoryList | undefined;
  readError: Error | null;
  readFailures: number;
  selectedFileName: string | null;
  editor: MemoryEditorState;
  isSaving: boolean;
  isDeleting: boolean;
  isCreating: boolean;
  shareError: Error | null;
}>();
const emit = defineEmits<{
  open: [memory: MemorySummary];
  newMemory: [];
  create: [memory: NewMemory];
  save: [];
  delete: [];
}>();
const isShared = defineModel<boolean>('isShared', { required: true });
const content = defineModel<string>('content', { required: true });
const query = ref('');
const render = useText();
const shownMemories = computed(() => list && findMemories(list.memories, query.value));
</script>

<template>
  <div class="settings-section">
    <BaseSectionHeader :title="text('settings.memories.title')">
      <BaseButton :label="text('settings.memories.newMemory')" @click="emit('newMemory')" />
    </BaseSectionHeader>
    <p class="muted"><AppText :text="text('settings.memories.intro')" /></p>
    <BaseSwitch v-model="isShared" :label="text('settings.memories.share')" :hint="text('settings.memories.shareHint')" />
    <BaseStatusMessage :message="shareError && describeError(shareError)" is-small />
    <BaseHint class="mono" :message="list?.directory ?? null" />
    <div class="memory-browser">
      <div class="memory-sidebar">
        <BaseTextInput
          v-model="query"
          type="search"
          :placeholder="text('settings.memories.search')"
          :label="text('settings.memories.search')"
        />
        <ul class="memory-list" :aria-label="render(text('settings.memories.title'))">
          <li v-if="readError !== null"><BaseErrorMessage :key="readFailures" :error="readError" /></li>
          <template v-else-if="shownMemories !== undefined">
            <li v-if="shownMemories.length === 0" class="muted"><AppText :text="text('settings.memories.empty')" /></li>
            <li v-for="memory in shownMemories" :key="memory.fileName">
              <button
                type="button"
                :class="['memory-item', { 'is-selected': memory.fileName === selectedFileName }]"
                @click="emit('open', memory)"
              >
                <span class="memory-item-title"
                  ><AppText :text="describeMemoryTitle(memory)" /><BasePill v-if="memory.type" :label="memory.type"
                /></span>
                <span class="muted memory-item-description"><AppText :text="memory.description" /></span>
              </button>
            </li>
          </template>
        </ul>
      </div>
      <MemoryEditor
        v-model:content="content"
        :editor="editor"
        :is-saving="isSaving"
        :is-deleting="isDeleting"
        :is-creating="isCreating"
        @save="emit('save')"
        @delete="emit('delete')"
        @create="emit('create', $event)"
      />
    </div>
  </div>
</template>
