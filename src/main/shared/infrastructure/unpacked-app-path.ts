const ASAR_ARCHIVE = 'app.asar';

export function buildUnpackedAppPath(appPath: string): string {
  return appPath.endsWith(ASAR_ARCHIVE) ? `${appPath}.unpacked` : appPath;
}
