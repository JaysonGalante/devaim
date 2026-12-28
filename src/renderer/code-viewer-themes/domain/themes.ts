import type { CodeViewerTheme } from '#shared/contract';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import { filterByQuery } from '#shared/filter-by-query.ts';

// The theme that the settings name. Null for Auto, and for a theme that is gone: the code then follows the theme of the window.
export function findTheme(id: string | undefined): CodeViewerTheme | null {
  return BUILT_IN_THEMES.find((theme) => theme.id === id) ?? null;
}

export function searchThemes(query: string): CodeViewerTheme[] {
  return filterByQuery(BUILT_IN_THEMES, query, ({ name }) => name);
}

// The colors that tell a theme from another one in a list, over its background.
export function listPreviewColors({ palette: { tokens } }: CodeViewerTheme): string[] {
  return [tokens.keyword, tokens.string, tokens.function, tokens.number];
}
