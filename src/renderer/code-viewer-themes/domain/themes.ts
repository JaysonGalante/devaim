import type { CodeViewerTheme } from '#shared/contract';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';

// The theme that the settings name. Null for Auto, and for a theme that is gone: the code then follows the theme of the window.
export function findTheme(id: string | undefined): CodeViewerTheme | null {
  return BUILT_IN_THEMES.find((theme) => theme.id === id) ?? null;
}
