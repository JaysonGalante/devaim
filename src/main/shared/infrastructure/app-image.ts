import path from 'node:path';

// The file of the AppImage that devaim runs from, or null. The terminal of another AppImage gives its variables to all it
// starts: they are the ones of devaim only when it runs from the folder that they name.
export function findOwnAppImage({ APPIMAGE, APPDIR }: Partial<Record<string, string>>, executablePath: string): string | null {
  return APPIMAGE && APPDIR && executablePath.startsWith(`${APPDIR}${path.sep}`) ? APPIMAGE : null;
}
