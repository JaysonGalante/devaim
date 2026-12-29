import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import { AUTO_CODE_VIEWER_THEME_ID, type CodeViewerTheme, type NewCodeViewerTheme } from '#shared/contract';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import { isSamePalette } from '#shared/code-viewer-themes/palette.ts';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { buildThemeFile, buildThemeId, checkTheme, isThemeId, parseThemeFile, tidyThemeName } from '../domain/theme-file.ts';
import type { ThemeFileStore } from './ports.ts';

interface ThemeFiles {
  themeFiles: ThemeFileStore;
}

// The themes that the user made, and those of devaim that the user changed, by name. A file that cannot be read is left out, and the
// log says why: it never stops devaim.
export function listSavedThemes({ themeFiles }: ThemeFiles): CodeViewerTheme[] {
  return readSavedThemes(themeFiles, (fault) => {
    console.warn(`A theme of the code is left out: ${fault}`);
  });
}

// A theme of devaim that has its own colors again needs no file. One of the user whose file is gone comes back: its colors matter more.
export function saveTheme({ themeFiles }: ThemeFiles, theme: CodeViewerTheme): CodeViewerTheme[] {
  const checked = keepBuiltInName(checkTheme(theme));
  const builtIn = findBuiltInTheme(checked.id);
  if (builtIn && isSamePalette(builtIn.palette, checked.palette)) themeFiles.remove(checked.id);
  else themeFiles.write(checked.id, buildThemeFile(checked));
  return readSavedThemes(themeFiles);
}

export function resetTheme({ themeFiles }: ThemeFiles, themeId: string): CodeViewerTheme[] {
  if (!findBuiltInTheme(themeId)) throw new Error(`${themeId} is no theme of devaim.`);
  themeFiles.remove(themeId);
  return readSavedThemes(themeFiles);
}

export function createTheme({ themeFiles }: ThemeFiles, theme: NewCodeViewerTheme): { id: string; themes: CodeViewerTheme[] } {
  const name = tidyThemeName(theme.name);
  if (name === '') throw new UserFacingError('errors.codeThemes.nameMissing');
  const others = [...BUILT_IN_THEMES, ...readSavedThemes(themeFiles)];
  if (others.some((other) => isSameName(other.name, name))) throw new UserFacingError('errors.codeThemes.nameTaken', { name });
  // A file that cannot be read keeps its id: the user can still repair it. On a Mac, Mine and mine are one file.
  const fileIds = themeFiles.listIds().map((id) => id.toLowerCase());
  const id = buildThemeId(name, new Set([...others.map((other) => other.id), ...fileIds]));
  themeFiles.write(id, buildThemeFile(checkTheme({ ...theme, id, name })));
  return { id, themes: readSavedThemes(themeFiles) };
}

export async function deleteTheme(
  { themeFiles, settings, confirmation }: ThemeFiles & { settings: SettingsStore; confirmation: Confirmation },
  themeId: string,
): Promise<CodeViewerTheme[] | null> {
  const theme = findBuiltInTheme(themeId) ? null : readSavedTheme(themeFiles, themeId);
  if (!theme) throw new Error(`${themeId} is no theme of the user.`);
  const isConfirmed = await confirmation.confirm({
    message: text('settings.codeThemes.deleteConfirm', { name: theme.name }),
    details: [text('settings.codeThemes.deleteDetails')],
    confirmLabel: text('settings.codeThemes.delete'),
  });
  if (!isConfirmed) return null;
  themeFiles.remove(themeId);
  if (settings.fetch().codeViewerThemeId === themeId) settings.update({ codeViewerThemeId: AUTO_CODE_VIEWER_THEME_ID });
  return readSavedThemes(themeFiles);
}

// tell gets the fault of each file left out. A change says nothing: devaim told them as it started.
function readSavedThemes(themeFiles: ThemeFileStore, tell: (fault: string) => void = () => undefined): CodeViewerTheme[] {
  try {
    return themeFiles
      .listIds()
      .flatMap((themeId) => readSavedTheme(themeFiles, themeId, tell) ?? [])
      .sort((first, second) => first.name.localeCompare(second.name));
  } catch (error) {
    tell(describeFault(error));
    return [];
  }
}

function readSavedTheme(
  themeFiles: ThemeFileStore,
  themeId: string,
  tell: (fault: string) => void = () => undefined,
): CodeViewerTheme | null {
  try {
    if (!isThemeId(themeId)) throw new Error('The name of the file is not words in small letters joined with "-".');
    const content = themeFiles.read(themeId);
    if (content === null) return null;
    const theme = parseThemeFile(content);
    if (theme.id !== themeId) throw new Error('id is not the name of the file.');
    return keepBuiltInName(theme);
  } catch (error) {
    tell(describeFault(error));
    return null;
  }
}

// Without the path of an error of the system: it holds the name that the user gave.
function describeFault(error: unknown): string {
  return (error as NodeJS.ErrnoException).code ?? (error as Error).message;
}

function findBuiltInTheme(themeId: string): CodeViewerTheme | undefined {
  return BUILT_IN_THEMES.find(({ id }) => id === themeId);
}

// The user changes the colors of a theme of devaim, not its name.
function keepBuiltInName(theme: CodeViewerTheme): CodeViewerTheme {
  return { ...theme, name: findBuiltInTheme(theme.id)?.name ?? theme.name };
}

function isSameName(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}
