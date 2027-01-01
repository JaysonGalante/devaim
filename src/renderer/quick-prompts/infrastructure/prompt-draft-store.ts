import type { PromptDraft, PromptDraftStore } from '../application/ports.ts';

const PREFIX = 'quickPromptDraft:';

// Changing the app language reloads the window. Closing the window ends its session and drops these drafts.
export function createPromptDraftStore(storage: Storage = window.sessionStorage): PromptDraftStore {
  return { readAll, write, forget };

  function readAll(): Map<string, PromptDraft> {
    const messages = new Map<string, PromptDraft>();
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith(PREFIX)) continue;
      const value = storage.getItem(key);
      if (value) messages.set(key.slice(PREFIX.length), readDraft(value));
    }
    return messages;
  }

  function write(id: string, draft: PromptDraft): void {
    try {
      storage.setItem(PREFIX + id, JSON.stringify(draft));
    } catch {
      // Storage is full. Keep editing in memory and avoid restoring an older version on reload.
      forget(id);
    }
  }

  function forget(id: string): void {
    storage.removeItem(PREFIX + id);
  }
}

function readDraft(value: string): PromptDraft {
  try {
    const draft: unknown = JSON.parse(value);
    if (draft && typeof draft === 'object' && 'message' in draft && typeof draft.message === 'string') {
      const submissionId = 'submissionId' in draft && typeof draft.submissionId === 'string' ? draft.submissionId : undefined;
      return { message: draft.message, submissionId };
    }
  } catch {
    // Older drafts contain just the text.
  }
  return { message: value };
}
