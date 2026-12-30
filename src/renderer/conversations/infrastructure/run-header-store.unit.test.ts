import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRunHeaderStore } from './run-header-store.ts';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('createRunHeaderStore', () => {
  it('gives back the choice of each project, even in another window, until the project is forgotten', () => {
    const before = createRunHeaderStore();
    before.writeIsMinimized('project-1', true);
    before.writeIsMinimized('project-2', true);
    before.writeIsMinimized('project-2', false);
    const store = createRunHeaderStore();
    const read = () => ['project-1', 'project-2', 'project-3'].map((id) => store.readIsMinimized(id));
    const kept = read();

    store.forgetProject('project-1');

    expect({ kept, left: read(), storage: localStorage.length }).toEqual({
      kept: [true, false, false],
      left: [false, false, false],
      storage: 0,
    });
  });

  it('goes on when the storage is full', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('The storage is full.');
    });

    expect(() => {
      createRunHeaderStore().writeIsMinimized('project-1', true);
    }).not.toThrow();
  });
});
