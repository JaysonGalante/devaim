import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChangesViewStore } from './changes-view-store.ts';

afterEach(() => {
  localStorage.clear();
});

describe('createChangesViewStore', () => {
  it('gives back the view of each project, even in another window, until the project is forgotten', () => {
    const before = createChangesViewStore();
    before.write('project-1', 'commits');
    before.write('project-2', 'branch');
    const store = createChangesViewStore();
    const kept = [store.read('project-1'), store.read('project-2'), store.read('project-3')];

    store.forgetProject('project-1');

    expect({ kept, left: [store.read('project-1'), store.read('project-2')] }).toEqual({
      kept: ['commits', 'branch', null],
      left: [null, 'branch'],
    });
  });

  it('gives nothing for a view that this devaim does not have', () => {
    localStorage.setItem('changesView:project-1', 'by-author');

    expect(createChangesViewStore().read('project-1')).toBeNull();
  });

  it('lets the view change when the storage is full', () => {
    const setItem = vi.fn(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });

    expect(() => {
      createChangesViewStore({ setItem } as unknown as Storage).write('project-1', 'branch');
    }).not.toThrow();
    expect(setItem).toHaveBeenCalledOnce();
  });
});
