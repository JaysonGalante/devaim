import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { FileDialogs, FileType } from '#main/shared/infrastructure/file-dialogs.ts';
import { AUTO_CODE_VIEWER_THEME_ID, type AddedCodeViewerTheme, type CodeViewerTheme, type NewCodeViewerTheme } from '#shared/contract';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import { isSamePalette } from '#shared/code-viewer-themes/palette.ts';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import {
  THEME_FILE_EXTENSION,
  buildFreeName,
  buildThemeFile,
  buildThemeId,
  checkTheme,
  isSameName,
  isThemeId,
  parseThemeFile,
  tidyThemeName,
} from '../domain/theme-file.ts';
import type { ThemeFileStore, UserFiles } from './ports.ts';

interface ThemeFiles {
  themeFiles: ThemeFileStore;
}

interface FileExchange {
  fileDialogs: FileDialogs;
  userFiles: UserFiles;
}

const THEME_FILES: FileType = { name: text('settings.codeThemes.fileType'), extension: THEME_FILE_EXTENSION };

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

export function createTheme({ themeFiles }: ThemeFiles, theme: NewCodeViewerTheme): AddedCodeViewerTheme {
  const name = tidyThemeName(theme.name);
  if (name === '') throw new UserFacingError('errors.codeThemes.nameMissing');
  const others = listThemes(themeFiles);
  if (others.some((other) => isSameName(other.name, name))) throw new UserFacingError('errors.codeThemes.nameTaken', { name });
  return addTheme(themeFiles, { ...theme, id: buildThemeId(name, listTakenIds(themeFiles, others)), name });
}

// Adds the theme of a file that the user chooses, or gives null when they choose none. It never takes the place of another theme: one
// with a name or an id that is taken gets a free one.
export async function importTheme({ themeFiles, fileDialogs, userFiles }: ThemeFiles & FileExchange): Promise<AddedCodeViewerTheme | null> {
  const filePath = await fileDialogs.chooseFile({ title: text('settings.codeThemes.importTitle'), type: THEME_FILES });
  if (filePath === null) return null;
  const theme = parseThemeFile(userFiles.read(filePath));
  const others = listThemes(themeFiles);
  const takenIds = listTakenIds(themeFiles, others);
  const name = buildFreeName(
    theme.name,
    others.map((other) => other.name),
  );
  return addTheme(themeFiles, { ...theme, id: takenIds.has(theme.id) ? buildThemeId(name, takenIds) : theme.id, name });
}

// Writes the theme in a file that the user chooses, and gives its path. Null when they choose none.
export async function exportTheme({ fileDialogs, userFiles }: FileExchange, theme: CodeViewerTheme): Promise<string | null> {
  const checked = keepBuiltInName(checkTheme(theme));
  const filePath = await fileDialogs.chooseDestination({
    title: text('settings.codeThemes.exportTitle', { name: checked.name }),
    fileName: `${checked.id}.${THEME_FILE_EXTENSION}`,
    type: THEME_FILES,
  });
  if (filePath !== null) userFiles.write(filePath, buildThemeFile(checked));
  return filePath;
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

function addTheme(themeFiles: ThemeFileStore, theme: CodeViewerTheme): AddedCodeViewerTheme {
  const checked = checkTheme(theme);
  themeFiles.write(checked.id, buildThemeFile(checked));
  return { id: checked.id, name: checked.name, themes: readSavedThemes(themeFiles) };
}

function listThemes(themeFiles: ThemeFileStore): CodeViewerTheme[] {
  return [...BUILT_IN_THEMES, ...readSavedThemes(themeFiles)];
}

// A file that cannot be read keeps its id: the user can still repair it. On a Mac, Mine and mine are one file.
function listTakenIds(themeFiles: ThemeFileStore, themes: readonly CodeViewerTheme[]): ReadonlySet<string> {
  return new Set([...themes.map(({ id }) => id), ...themeFiles.listIds().map((id) => id.toLowerCase())]);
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
  if (error instanceof UserFacingError) return [error.text.key, ...Object.values(error.text.params)].join(' ');
  return (error as NodeJS.ErrnoException).code ?? (error as Error).message;
}

function findBuiltInTheme(themeId: string): CodeViewerTheme | undefined {
  return BUILT_IN_THEMES.find(({ id }) => id === themeId);
}

// The user changes the colors of a theme of devaim, not its name.
function keepBuiltInName(theme: CodeViewerTheme): CodeViewerTheme {
  return { ...theme, name: findBuiltInTheme(theme.id)?.name ?? theme.name };
}
