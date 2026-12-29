import { AUTO_CODE_VIEWER_THEME_ID, type CodeViewerTheme } from '#shared/contract';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import { DEVAIM_DARK, DEVAIM_LIGHT } from '#shared/code-viewer-themes/devaim-themes.ts';
import { filterByQuery } from '#shared/filter-by-query.ts';

export interface ListedTheme {
  // In the colors that the user saved.
  readonly theme: CodeViewerTheme;
  // Whether devaim ships it. The user made the others.
  readonly isBuiltIn: boolean;
  // Whether the user changed the colors of a theme that devaim ships.
  readonly isModified: boolean;
}

// The themes of the user, then those of devaim, each in the colors that the user gave it.
export function listThemes(saved: readonly CodeViewerTheme[]): ListedTheme[] {
  const savedById = new Map(saved.map((theme) => [theme.id, theme]));
  const builtIns = BUILT_IN_THEMES.map((theme): ListedTheme => {
    const changed = savedById.get(theme.id);
    return { theme: changed ?? theme, isBuiltIn: true, isModified: changed !== undefined };
  });
  const builtInIds = new Set(BUILT_IN_THEMES.map(({ id }) => id));
  const customs = saved
    .filter(({ id }) => !builtInIds.has(id))
    .map((theme): ListedTheme => ({ theme, isBuiltIn: false, isModified: false }));
  return [...customs, ...builtIns];
}

export function searchThemes(themes: readonly ListedTheme[], query: string): ListedTheme[] {
  return filterByQuery(themes, query, ({ theme }) => theme.name);
}

// The id of the choice that the settings hold. Auto stands for a theme that is gone.
export function findChoice(themes: readonly ListedTheme[], id: string | undefined): string {
  return themes.some(({ theme }) => theme.id === id) && id !== undefined ? id : AUTO_CODE_VIEWER_THEME_ID;
}

// The theme that a choice shows. Auto shows the one of devaim that goes with the theme of the window.
export function findShownTheme(themes: readonly ListedTheme[], choice: string, isDark: boolean): ListedTheme {
  const { id } = isDark ? DEVAIM_DARK : DEVAIM_LIGHT;
  const shown = themes.find(({ theme }) => theme.id === choice) ?? themes.find(({ theme }) => theme.id === id);
  if (!shown) throw new Error(`devaim ships no theme ${id}.`);
  return shown;
}

// The colors that tell a theme from another one in a list, over its background.
export function listPreviewColors({ palette: { tokens } }: CodeViewerTheme): string[] {
  return [tokens.keyword, tokens.string, tokens.function, tokens.number];
}
