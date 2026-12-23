import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUnsavedTextStore } from './unsaved-text-store.ts';

const UNSAVED = { markdown: '# Mine', base: null };

afterEach(() => {
  localStorage.clear();
});

describe('createUnsavedTextStore', () => {
  it('gives back the text of a file, even in another window, until it is forgotten', () => {
    createUnsavedTextStore().write('project-1', 'investigation.md', UNSAVED);
    const store = createUnsavedTextStore();
    const kept = store.read('project-1', 'investigation.md');

    store.forget('project-1', 'investigation.md');

    expect({ kept, left: store.read('project-1', 'investigation.md'), keys: localStorage.length }).toEqual({
      kept: UNSAVED,
      left: null,
      keys: 0,
    });
  });

  it('keeps the text of each file of each project apart', () => {
    const store = createUnsavedTextStore();

    store.write('project-1', 'investigation.md', UNSAVED);

    expect([store.read('project-2', 'investigation.md'), store.read('project-1', 'decisions.md')]).toEqual([null, null]);
  });

  it('forgets every text of a project, and nothing else of the window', () => {
    const store = createUnsavedTextStore();
    for (const fileName of ['investigation.md', 'reviews/functional-review.md']) store.write('project-1', fileName, UNSAVED);
    store.write('project-12', 'investigation.md', UNSAVED);
    localStorage.setItem('settingsSection', 'about');

    store.forgetProject('project-1');

    expect(Object.keys(localStorage).sort()).toEqual(['settingsSection', 'unsavedText:project-12/investigation.md']);
  });

  it('lets the editor go on when the storage is full', () => {
    const setItem = vi.fn(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const store = createUnsavedTextStore({ setItem } as unknown as Storage);

    expect(() => {
      store.write('project-1', 'investigation.md', UNSAVED);
    }).not.toThrow();
    expect(setItem).toHaveBeenCalledOnce();
  });
});
