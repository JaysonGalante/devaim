import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, ref, shallowRef } from 'vue';
import type { MemoryList, MemorySummary, NewMemory } from '#shared/contract';
import type { MemoryEditorState } from '../domain/memories.ts';
import { MEMORY_GATEWAY } from './ports.ts';
import { createMemory, deleteMemory, memoriesQuery, readMemoryToEdit, writeMemory } from './queries.ts';

export interface Memories {
  // The folder of the memories and each memory, the last changed first, as last read. Undefined until the first read
  // answers.
  readonly list: Readonly<Ref<MemoryList | undefined>>;
  // Why the last read failed, until a read succeeds, and how many reads failed, so that a screen reader hears the
  // failure of each read, even in the same words.
  readonly readError: Readonly<Ref<Error | null>>;
  readonly readFailures: Readonly<Ref<number>>;
  // The memory the user last opened, until the user asks for a new one or deletes it.
  readonly selectedFileName: Readonly<Ref<string | null>>;
  readonly editor: Readonly<Ref<MemoryEditorState>>;
  // The content of the memory open, as the user edits it. Nothing outside replaces it while it is open.
  readonly content: Ref<string>;
  // While the memory open is saved, deleted, or while the new memory of the form shown is created.
  readonly isSaving: Readonly<Ref<boolean>>;
  readonly isDeleting: Readonly<Ref<boolean>>;
  readonly isCreating: Readonly<Ref<boolean>>;
  // Reads the content of a memory, then opens it. The editor shows what the user last asked for: a memory opened, or
  // the form of a new one, whatever answers last.
  readonly open: (memory: MemorySummary) => void;
  // Shows the form of a new memory, afresh.
  readonly showNewMemoryForm: () => void;
  // Creates the memory of the form shown, then opens it.
  readonly create: (memory: NewMemory) => void;
  readonly save: () => void;
  // Deletes the memory open once the user confirms it: the main process asks.
  readonly deleteOpenMemory: () => void;
}

interface MemoryChange {
  readonly id: number;
  readonly fileName: string;
}

interface MemorySave extends MemoryChange {
  readonly content: string;
}

// The memories that devaim shares with the agents, which the settings view reads again each time it shows Settings →
// Memories, and the memory the user opens, creates, saves or deletes there.
export function useMemories(): Memories {
  const memories = inject(MEMORY_GATEWAY);
  if (!memories) throw new Error('The memories gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const data = { queryClient, memories };
  const listQuery = memoriesQuery(memories);
  // errorUpdateCount counts each read that fails, even with the same error.
  const { data: list, error: readError, errorUpdateCount: readFailures } = useQuery(listQuery);
  const selectedFileName = ref<string | null>(null);
  const editor = shallowRef<MemoryEditorState>({ kind: 'empty', isDeleted: false });
  const content = ref('');
  // The id of what the user last asked the editor to show: a memory opened or the form of a new one.
  let lastId = 0;
  const shownId = computed(() => (editor.value.kind === 'empty' ? null : editor.value.id));

  // How a save or a deletion of the memory open ended, while it is still open.
  function endChange(id: number, outcome: 'saved' | Error): void {
    const shown = editor.value;
    if (shown.kind === 'open' && shown.id === id) editor.value = { ...shown, outcome, outcomes: shown.outcomes + 1 };
  }

  const saving = useMutation({
    mutationFn: ({ fileName, content: saved }: MemorySave) => writeMemory(data, fileName, saved),
    onSuccess: (_, { id }) => {
      endChange(id, 'saved');
    },
    onError: (error, { id }) => {
      endChange(id, error);
    },
  });
  const deleting = useMutation<boolean, Error, MemoryChange>({
    mutationFn: ({ fileName }) => deleteMemory(data, fileName),
    onSuccess: (isDeleted, { id }) => {
      const shown = editor.value;
      if (!isDeleted || shown.kind !== 'open' || shown.id !== id) return;
      selectedFileName.value = null;
      editor.value = { kind: 'empty', isDeleted: true };
    },
    onError: (error, { id }) => {
      endChange(id, error);
    },
  });
  const creating = useMutation<string, Error, { readonly id: number; readonly memory: NewMemory }>({
    mutationFn: ({ memory }) => createMemory(data, memory),
    // The list was read again before the create ended: the memory created opens from it, unless the user went
    // elsewhere meanwhile.
    onSuccess: (fileName, { id }) => {
      const created = queryClient.getQueryData(listQuery.queryKey)?.memories.find((memory) => memory.fileName === fileName);
      if (id === lastId && created) open(created);
    },
    onError: (error, { id }) => {
      const shown = editor.value;
      if (shown.kind === 'new' && shown.id === id) editor.value = { ...shown, createError: error, failures: shown.failures + 1 };
    },
  });

  function open(memory: MemorySummary): void {
    selectedFileName.value = memory.fileName;
    lastId += 1;
    const id = lastId;
    readMemoryToEdit(data, memory.fileName).then(
      (read) => {
        if (id !== lastId) return;
        content.value = read;
        editor.value = { kind: 'open', id, memory, readAt: Date.now(), outcome: null, outcomes: 0 };
      },
      (error: unknown) => {
        if (id === lastId) editor.value = { kind: 'unreadable', id, memory, error };
      },
    );
  }

  return {
    list,
    readError,
    readFailures,
    selectedFileName,
    editor,
    content,
    isSaving: computed(() => saving.isPending.value && saving.variables.value?.id === shownId.value),
    isDeleting: computed(() => deleting.isPending.value && deleting.variables.value?.id === shownId.value),
    isCreating: computed(() => creating.isPending.value && creating.variables.value?.id === shownId.value),
    open,
    showNewMemoryForm: () => {
      selectedFileName.value = null;
      lastId += 1;
      editor.value = { kind: 'new', id: lastId, createError: null, failures: 0 };
    },
    create: (memory) => {
      if (editor.value.kind === 'new') creating.mutate({ id: editor.value.id, memory });
    },
    save: () => {
      const shown = editor.value;
      if (shown.kind === 'open') saving.mutate({ id: shown.id, fileName: shown.memory.fileName, content: content.value });
    },
    deleteOpenMemory: () => {
      const shown = editor.value;
      if (shown.kind === 'open') deleting.mutate({ id: shown.id, fileName: shown.memory.fileName });
    },
  };
}
