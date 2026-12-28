import { type Ref, computed, shallowRef } from 'vue';
import type { DraftFile, MessageDraft } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { MAX_MESSAGE_FILES_BYTES } from '#shared/message-files.ts';
import { findMention } from '#shared/message-mentions.ts';

// A file from outside the project that goes with the next message.
export interface Upload {
  readonly id: string;
  readonly name: string;
  readonly isImage: boolean;
  readonly size: number;
  // In base64, as the main process takes it. Null while devaim reads it.
  readonly content: string | null;
}

export interface MessageDraftState {
  // What the user writes. It stays until the agent has it.
  readonly text: Ref<string>;
  readonly uploads: Readonly<Ref<readonly Upload[]>>;
  // The user chose a file of the project, whose path is in the text.
  readonly mention: (path: string) => void;
  // Fails on the first file that does not fit, or that devaim cannot read, and keeps the others.
  readonly attach: (files: readonly File[]) => Promise<void>;
  readonly detach: (uploadId: string) => void;
  readonly isBlank: Readonly<Ref<boolean>>;
  // The message as it is now, once its files are read.
  readonly build: () => Promise<MessageDraft>;
  // The agent has this message: what the user wrote or attached meanwhile stays.
  readonly forget: (sent: MessageDraft) => void;
}

export function useMessageDraft(): MessageDraftState {
  const text = shallowRef('');
  const uploads = shallowRef<readonly Upload[]>([]);
  const mentioned = shallowRef<readonly string[]>([]);
  const reads = new Map<string, Promise<void>>();
  const sentUploads = new WeakMap<MessageDraft, ReadonlySet<string>>();
  let uploadCount = 0;
  const detach = (uploadId: string) => {
    reads.delete(uploadId);
    uploads.value = uploads.value.filter(({ id }) => id !== uploadId);
  };
  // The file shows at once, as a large one takes a while to read.
  const add = (file: File): Promise<void> => {
    const taken = uploads.value.reduce((sum, { size }) => sum + size, 0);
    if (taken + file.size > MAX_MESSAGE_FILES_BYTES) {
      return Promise.reject(new UserFacingError('errors.agents.fileTooLarge', { file: file.name }));
    }
    uploadCount += 1;
    const id = `upload-${String(uploadCount)}`;
    uploads.value = [...uploads.value, { id, name: file.name, isImage: file.type.startsWith('image/'), size: file.size, content: null }];
    const read = readContent(file).then(
      (content) => {
        uploads.value = uploads.value.map((upload) => (upload.id === id ? { ...upload, content } : upload));
      },
      (error: unknown) => {
        detach(id);
        throw error;
      },
    );
    reads.set(id, read);
    return read;
  };

  return {
    text,
    uploads,
    isBlank: computed(() => text.value.trim() === '' && uploads.value.length === 0),
    mention: (path) => {
      if (!mentioned.value.includes(path)) mentioned.value = [...mentioned.value, path];
    },
    attach: async (files) => {
      const failure = (await Promise.allSettled(files.map(add))).find(({ status }) => status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
    },
    detach,
    build: async () => {
      const message = text.value.trim();
      // The user can have removed the name of a file from the text.
      const paths = mentioned.value.filter((path) => findMention(message, `@${path}`) !== null);
      const ids = new Set(uploads.value.map(({ id }) => id));
      await Promise.all([...reads].flatMap(([id, read]) => (ids.has(id) ? [read] : [])));
      const files = uploads.value.flatMap(({ id, name, content }): DraftFile[] =>
        ids.has(id) && content !== null ? [{ kind: 'upload', name, content }] : [],
      );
      const draft = { text: message, files: [...paths.map((path): DraftFile => ({ kind: 'project-file', path })), ...files] };
      sentUploads.set(draft, ids);
      return draft;
    },
    forget: (sent) => {
      sentUploads.get(sent)?.forEach(detach);
      if (text.value.trim() !== sent.text) return;
      text.value = '';
      mentioned.value = [];
    },
  };
}

function readContent(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve((reader.result as string).replace(/^data:[^,]*,/, ''));
    };
    // Such as a folder, which the user can drop too.
    reader.onerror = () => {
      reject(new UserFacingError('errors.agents.fileNotAttached', { file: file.name }));
    };
    reader.readAsDataURL(file);
  });
}
