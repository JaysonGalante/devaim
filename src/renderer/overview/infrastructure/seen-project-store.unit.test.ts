import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSeenProjectStore } from './seen-project-store.ts';

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('createSeenProjectStore', () => {
  it('gives back when each project was seen, even in another window, until the project is forgotten', () => {
    const before = createSeenProjectStore();
    before.write('project-1', 1000);
    before.write('project-2', 2000);
    const store = createSeenProjectStore();
    const kept = [store.read('project-1'), store.read('project-2'), store.read('project-3')];

    store.forgetProject('project-1');

    expect({ kept, left: [store.read('project-1'), store.read('project-2')] }).toEqual({ kept: [1000, 2000, null], left: [null, 2000] });
  });

  it('keeps when it began, from the first time that it is asked for', () => {
    vi.useFakeTimers({ now: 5000 });
    const first = createSeenProjectStore().readStart();
    vi.setSystemTime(9000);

    const later = createSeenProjectStore().readStart();

    expect([first, later]).toEqual([5000, 5000]);
  });

  it.each(['', 'yesterday', 'NaN'])('takes what is no time, %j, as nothing', (stored) => {
    vi.useFakeTimers({ now: 5000 });
    localStorage.setItem('seenProject:project-1', stored);
    localStorage.setItem('seenProjectsSince', stored);
    const store = createSeenProjectStore();

    expect([store.read('project-1'), store.readStart()]).toEqual([null, 5000]);
  });

  it('goes on when the storage is full', () => {
    const setItem = vi.fn(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const store = createSeenProjectStore({ getItem: () => null, setItem } as unknown as Storage);

    expect(() => {
      store.write('project-1', 1000);
      store.readStart();
    }).not.toThrow();
    expect(setItem).toHaveBeenCalledTimes(2);
  });
});
