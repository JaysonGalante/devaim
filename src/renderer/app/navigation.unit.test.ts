import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useNavigation } from './navigation.ts';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const PROJECTS = [{ id: 'latest' }, { id: 'older' }];

// What the window kept on this computer the last time, then the navigation of a window that opens.
async function openWindow(kept: Record<string, string> = {}) {
  for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value);
  const app = createScreenApp();
  await app.router.isReady();
  const navigation = await app.mountComposable(() => useNavigation());
  return { router: app.router, navigation };
}

const readKept = () => Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)]));

describe('useNavigation', () => {
  it.each([
    { selection: 'older', expected: { selection: 'older', section: null }, kept: { selection: 'older' } },
    { selection: 'tasks', expected: { selection: 'tasks', section: null }, kept: { selection: 'tasks' } },
    { selection: 'overview', expected: { selection: 'overview', section: null }, kept: { selection: 'overview' } },
  ])('shows $selection, which this computer remembers', async ({ selection, expected, kept }) => {
    const { navigation } = await openWindow({ selection: 'settings' });

    await navigation.show(selection);

    expect(navigation.current).toEqual({ ...expected, place: null, takesFocus: false });
    expect(readKept()).toEqual(kept);
  });

  it.each([
    { view: 'settings', key: 'settingsSection', other: 'help' },
    { view: 'help', key: 'helpPage', other: 'settings' },
  ])('shows $view on the section that it showed last, also once devaim opened again', async ({ view, key, other }) => {
    const { navigation } = await openWindow({ [key]: 'first' });

    await navigation.show(view);
    const atFirst = navigation.current.section;
    await navigation.show(view, { section: 'second' });
    const chosen = { section: navigation.current.section, kept: readKept() };
    await navigation.show(other);
    const elsewhere = navigation.current.section;
    await navigation.show(view);

    expect({ atFirst, chosen, elsewhere, back: navigation.current.section }).toEqual({
      atFirst: 'first',
      chosen: { section: 'second', kept: { selection: view, [key]: 'second' } },
      elsewhere: null,
      back: 'second',
    });
  });

  it('remembers the section until the window closes when this computer cannot keep it', async () => {
    const { navigation } = await openWindow({ settingsSection: 'accounts' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });

    await navigation.show('settings', { section: 'agents' });
    await navigation.show('tasks');
    await navigation.show('settings');

    expect(navigation.current.section).toBe('agents');
  });

  it('gives a new show each time, even of the screen already on show, and asks for the focus only when told', async () => {
    const { navigation } = await openWindow();

    await navigation.show('settings', { section: 'agents', takesFocus: true });
    const first = navigation.current;
    await navigation.show('settings');
    const second = navigation.current;
    await navigation.showAgain();
    const third = navigation.current;

    expect(new Set([first, second, third]).size).toBe(3);
    expect([first, second, third]).toEqual([
      { selection: 'settings', section: 'agents', place: null, takesFocus: true },
      { selection: 'settings', section: 'agents', place: null, takesFocus: false },
      { selection: 'settings', section: 'agents', place: null, takesFocus: true },
    ]);
  });

  it('opens a project on a tab once, when told, and as the user left it the next time', async () => {
    const { navigation } = await openWindow();

    const place = { tab: 'changes', item: '/worktrees/api' } as const;
    await navigation.show('older', { place });
    const told = navigation.current.place;
    await navigation.show('older');

    expect({ told, next: navigation.current.place, kept: readKept() }).toEqual({ told: place, next: null, kept: { selection: 'older' } });
  });

  it('leaves nothing to go back to', async () => {
    const { navigation, router } = await openWindow();
    await navigation.show('older');
    await navigation.show('help');

    router.back();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(navigation.current.selection).toBe('help');
  });

  it.each([
    { kept: { selection: 'older' }, expected: 'older' },
    { kept: { selection: 'help' }, expected: 'help' },
    { kept: { selection: 'gone' }, expected: 'overview' },
  ])('opens on what the window showed last, unless it is gone: $kept.selection', async ({ kept, expected }) => {
    const { navigation } = await openWindow(kept);

    await navigation.showFirst(PROJECTS);

    expect({ shown: navigation.current.selection, kept: readKept() }).toEqual({ shown: expected, kept: { selection: expected } });
  });
});
