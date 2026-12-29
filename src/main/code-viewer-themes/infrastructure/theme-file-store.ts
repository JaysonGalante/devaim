import fs from 'node:fs';
import path from 'node:path';
import { readTextFile, writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import type { ThemeFileStore } from '../application/ports.ts';
import { THEME_FILE_EXTENSION } from '../domain/theme-file.ts';

const EXTENSION = `.${THEME_FILE_EXTENSION}`;

export function createThemeFileStore({ directory }: { directory: () => string }): ThemeFileStore {
  const buildPath = (themeId: string) => path.join(directory(), `${themeId}${EXTENSION}`);
  return {
    listIds() {
      if (!fs.existsSync(directory())) return [];
      return fs
        .readdirSync(directory())
        .filter((fileName) => fileName.endsWith(EXTENSION))
        .map((fileName) => fileName.slice(0, -EXTENSION.length));
    },
    read: (themeId) => readTextFile(buildPath(themeId)),
    write: (themeId, content) => writeFileAtomically(buildPath(themeId), content),
    remove: (themeId) => fs.rmSync(buildPath(themeId), { force: true }),
  };
}
