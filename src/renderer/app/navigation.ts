import { defineStore } from 'pinia';
import { computed, inject } from 'vue';
import { useRouter } from 'vue-router';
import { WINDOW_PREFERENCES } from '#renderer/desktop/index.ts';
import type { ProjectPlace } from '#renderer/workspaces/index.ts';
import { readShow, toLocation } from './router.ts';
import { type Selection, type ViewName, chooseFirstSelection } from './selection.ts';

const SELECTION_KEY = 'selection';
const SECTION_KEYS: Partial<Record<ViewName, string>> = { settings: 'settingsSection', help: 'helpPage' };

export interface ShowOptions {
  // The section to show. By default, the one that the view showed last.
  readonly section?: string;
  // Where a project opens. By default, as the user left it.
  readonly place?: ProjectPlace | null;
  readonly takesFocus?: boolean;
  readonly remembers?: boolean;
}

// What the window shows, which is its route, and how to show something else. This computer remembers the screen, and the
// section of each view, for the next time that devaim opens.
export const useNavigation = defineStore('navigation', () => {
  const router = useRouter();
  const preferences = inject(WINDOW_PREFERENCES);
  if (!preferences) throw new Error('The window preferences are not provided: createRendererApp() provides them.');
  const sections = new Map<Selection, string | null>(Object.entries(SECTION_KEYS).map(([view, key]) => [view, preferences.read(key)]));
  const current = computed(() => readShow(router.currentRoute.value));

  // Each route replaces the last one, so that the window has no history. Showing the same screen again is a new show too.
  async function show(
    selection: Selection,
    { section, place = null, takesFocus = false, remembers = true }: ShowOptions = {},
  ): Promise<void> {
    if (section !== undefined) keepSection(selection, section);
    if (remembers) remember(selection);
    const location = toLocation({ selection, section: sections.get(selection) ?? null, place, takesFocus });
    await router.replace({ ...location, force: true });
  }

  function remember(selection: Selection): void {
    preferences?.write(SELECTION_KEY, selection);
  }

  function keepSection(selection: Selection, section: string): void {
    sections.set(selection, section);
    const key = Object.entries(SECTION_KEYS).find(([view]) => view === selection)?.[1];
    if (key !== undefined) preferences?.write(key, section);
  }

  return {
    current,
    show,
    remember,
    showFirst: (projects: ReadonlyArray<{ readonly id: string }>) => show(chooseFirstSelection(preferences.read(SELECTION_KEY), projects)),
    // Gives the focus to the screen on show, such as once what had it is gone.
    showAgain: () => show(current.value.selection, { takesFocus: true }),
  };
});
