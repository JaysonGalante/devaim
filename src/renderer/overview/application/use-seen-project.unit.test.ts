import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { SEEN_PROJECT_STORE, type SeenProjectStore } from './ports.ts';
import { useSeenProjects } from './seen-projects.ts';
import { useSeenProject } from './use-seen-project.ts';

const at = (minutes: number) => Date.UTC(2026, 0, 5, 10, minutes);
const dateAt = (minutes: number) => new Date(at(minutes)).toISOString();

let isInFront: MockInstance<() => boolean>;

beforeEach(() => {
  // The window of the last test keeps what was seen as it closes, once that test is over.
  localStorage.clear();
  // devaim keeps what the user saw since 10:00.
  localStorage.setItem('seenProjectsSince', String(at(0)));
  vi.useFakeTimers({ now: at(10), toFake: ['Date'] });
  isInFront = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

// The window, on the projects one and two.
async function openWindow(shown: string | null = null, store?: SeenProjectStore) {
  const app = createScreenApp();
  if (store) app.app.provide(SEEN_PROJECT_STORE, store);
  const listProjects = (ids: string[]) =>
    app.data.queryClient.setQueryData(
      projectsQuery(app.devaim).queryKey,
      ids.map((id) => generateProject({ id })),
    );
  listProjects(['one', 'two']);
  const shownId = shallowRef(shown);
  const seen = await app.mountComposable(() => {
    useSeenProject(() => shownId.value);
    return useSeenProjects();
  });
  return {
    seen,
    listProjects,
    showAt: (minutes: number, projectId: string | null) => {
      vi.setSystemTime(at(minutes));
      shownId.value = projectId;
    },
    sendAt: (minutes: number, event: 'focus' | 'blur' | 'pagehide') => {
      vi.setSystemTime(at(minutes));
      window.dispatchEvent(new Event(event));
    },
  };
}

describe('what the user has seen of a project', () => {
  it('is everything while the window shows it, then what came before the user left it', async () => {
    const { seen, showAt } = await openWindow('one');
    const whileShown = seen.hasSeenSince('one', dateAt(59));

    showAt(20, 'two');

    expect({
      whileShown,
      onceLeft: [20, 21].map((minutes) => seen.hasSeenSince('one', dateAt(minutes))),
      other: seen.hasSeenSince('two', dateAt(59)),
    }).toEqual({ whileShown: true, onceLeft: [true, false], other: true });
  });

  it('is what came before devaim began to keep it, for a project never opened since', async () => {
    const { seen } = await openWindow();

    expect([-60, 0, 1].map((minutes) => seen.hasSeenSince('never-opened', dateAt(minutes)))).toEqual([true, true, false]);
  });

  it('stops while the user is in another app, and goes on once they are back', async () => {
    const { seen, sendAt } = await openWindow('one');

    sendAt(20, 'blur');
    const behind = seen.hasSeenSince('one', dateAt(25));
    sendAt(30, 'focus');

    expect([behind, seen.hasSeenSince('one', dateAt(25))]).toEqual([false, true]);
  });

  it('does not start while the window opens behind another app', async () => {
    isInFront.mockReturnValue(false);

    const { seen } = await openWindow('one');

    expect(seen.hasSeenSince('one', dateAt(5))).toBe(false);
  });

  it('is there again once devaim starts again, up to when it quit', async () => {
    const { sendAt } = await openWindow('one');
    sendAt(20, 'pagehide');

    const { seen } = await openWindow('two');

    expect([19, 21].map((minutes) => seen.hasSeenSince('one', dateAt(minutes)))).toEqual([true, false]);
  });

  it('is kept as soon as the user opens the project, as devaim can crash', async () => {
    await openWindow('one');

    const { seen } = await openWindow('two');

    expect(seen.hasSeenSince('one', dateAt(9))).toBe(true);
  });

  it('still counts when this computer cannot keep it, as with a full storage', async () => {
    const { seen, showAt } = await openWindow('one', {
      read: () => null,
      write: () => {},
      readStart: () => at(0),
      forgetProject: () => {},
    });

    showAt(20, 'two');

    expect([19, 21].map((minutes) => seen.hasSeenSince('one', dateAt(minutes)))).toEqual([true, false]);
  });

  it('is gone with a project that the user deletes while they look at it', async () => {
    const { listProjects, showAt } = await openWindow('one');

    listProjects(['two']);
    showAt(20, 'two');

    expect([localStorage.getItem('seenProject:one'), localStorage.getItem('seenProject:two')]).toEqual([null, String(at(20))]);
  });

  it('ends as the screen that follows it goes, which then hears nothing more', async () => {
    const listeners = new Set<unknown>();
    vi.spyOn(window, 'addEventListener').mockImplementation((_event, listener) => void listeners.add(listener));
    vi.spyOn(window, 'removeEventListener').mockImplementation((_event, listener) => void listeners.delete(listener));
    const app = createScreenApp();
    app.data.queryClient.setQueryData(projectsQuery(app.devaim).queryKey, [generateProject({ id: 'one' })]);
    const others = listeners.size;
    const { mounted } = await app.mountScreen({ setup: () => (useSeenProject(() => 'one'), () => null) }, {});
    const whileMounted = listeners.size - others;
    vi.setSystemTime(at(30));

    mounted.unmount();
    await Promise.resolve();

    expect({ whileMounted, left: listeners.size - others, seenAt: localStorage.getItem('seenProject:one') }).toEqual({
      ...{ whileMounted: 3, left: 0, seenAt: String(at(30)) },
    });
  });
});
