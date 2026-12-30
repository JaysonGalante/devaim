import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChangesChoiceStore } from './changes-choice-store.ts';

afterEach(() => {
  localStorage.clear();
});

describe('createChangesChoiceStore', () => {
  it('gives back the choices of each project, even in another window, until the project is forgotten', () => {
    const before = createChangesChoiceStore();
    before.writeView('project-1', 'commits');
    before.writeBranch('project-1', '/worktrees/side');
    before.writeLayout('project-1', 'flat');
    before.writeView('project-2', 'branch');
    const store = createChangesChoiceStore();
    const read = () => ['project-1', 'project-2'].map((id) => [store.readView(id), store.readBranch(id), store.readLayout(id)]);
    const kept = read();

    store.forgetProject('project-1');

    expect({ kept, left: read(), storage: localStorage.length }).toEqual({
      kept: [
        ['commits', '/worktrees/side', 'flat'],
        ['branch', null, 'tree'],
      ],
      left: [
        [null, null, 'tree'],
        ['branch', null, 'tree'],
      ],
      storage: 1,
    });
  });

  it('gives nothing for a view that this devaim does not have', () => {
    localStorage.setItem('changesView:project-1', 'by-author');

    expect(createChangesChoiceStore().readView('project-1')).toBeNull();
  });

  it('lets the choices change when the storage is full', () => {
    const setItem = vi.fn(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });

    const store = createChangesChoiceStore({ setItem } as unknown as Storage);

    expect(() => {
      store.writeView('project-1', 'branch');
      store.writeBranch('project-1', '/worktrees/side');
      store.writeLayout('project-1', 'flat');
    }).not.toThrow();
    expect(setItem).toHaveBeenCalledTimes(3);
  });
});
