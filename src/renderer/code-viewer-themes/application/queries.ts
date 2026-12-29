import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { type SettingsGateway, markSettingsStale, refreshSettings } from '#renderer/settings/index.ts';
import { markStale, runChange } from '#renderer/shared/cache/index.ts';
import type { AddedCodeViewerTheme, CodeViewerTheme, NewCodeViewerTheme } from '#shared/contract';
import type { CodeViewerThemeGateway } from './ports.ts';

export interface ThemeData {
  queryClient: QueryClient;
  codeViewerThemes: CodeViewerThemeGateway;
}

const SAVED_KEY = ['code-viewer-themes', 'saved'] as const;

// The themes that the user made or changed. Seeded when the window starts, then kept by the result of each change: never read again.
export function savedThemesQuery(codeViewerThemes: CodeViewerThemeGateway) {
  return queryOptions({ queryKey: SAVED_KEY, queryFn: () => codeViewerThemes.listSavedCodeViewerThemes() });
}

export function connectCodeViewerThemes({ queryClient }: Pick<ThemeData, 'queryClient'>): void {
  queryClient.setQueryDefaults(SAVED_KEY, { staleTime: Infinity, gcTime: Infinity });
}

export function writeSavedThemes(queryClient: QueryClient, themes: CodeViewerTheme[]): void {
  queryClient.setQueryData<CodeViewerTheme[]>(SAVED_KEY, themes);
}

export async function saveTheme({ queryClient, codeViewerThemes }: ThemeData, theme: CodeViewerTheme): Promise<void> {
  writeSavedThemes(queryClient, await runThemeChange(queryClient, () => codeViewerThemes.saveCodeViewerTheme(theme)));
}

export async function resetTheme({ queryClient, codeViewerThemes }: ThemeData, themeId: string): Promise<void> {
  writeSavedThemes(queryClient, await runThemeChange(queryClient, () => codeViewerThemes.resetCodeViewerTheme(themeId)));
}

// The id of the theme created.
export async function createTheme({ queryClient, codeViewerThemes }: ThemeData, theme: NewCodeViewerTheme): Promise<string> {
  const { id, themes } = await runThemeChange(queryClient, () => codeViewerThemes.createCodeViewerTheme(theme));
  writeSavedThemes(queryClient, themes);
  return id;
}

// The theme that the user imported. Null when they chose no file.
export async function importTheme({ queryClient, codeViewerThemes }: ThemeData): Promise<Pick<AddedCodeViewerTheme, 'id' | 'name'> | null> {
  const added = await runThemeChange(queryClient, () => codeViewerThemes.importCodeViewerTheme());
  if (added === null) return null;
  writeSavedThemes(queryClient, added.themes);
  return { id: added.id, name: added.name };
}

// False when the user does not confirm. The settings can go back to Auto: the window reads them again.
export async function deleteTheme(
  { queryClient, codeViewerThemes, settings }: ThemeData & { settings: SettingsGateway },
  themeId: string,
): Promise<boolean> {
  const themes = await runThemeChange(queryClient, () => codeViewerThemes.deleteCodeViewerTheme(themeId));
  if (themes === null) return false;
  writeSavedThemes(queryClient, themes);
  await refreshSettings({ queryClient, settings }).catch(() => markSettingsStale(queryClient));
  return true;
}

function runThemeChange<Result>(queryClient: QueryClient, call: () => Promise<Result>): Promise<Result> {
  return runChange(call, () => markStale(queryClient, [SAVED_KEY]));
}
