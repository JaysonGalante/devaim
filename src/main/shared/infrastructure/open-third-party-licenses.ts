import path from 'node:path';
import { UserFacingError } from '#shared/errors.ts';
import type { FolderOpener } from './open-folder.ts';

export const THIRD_PARTY_LICENSES_FILE = 'THIRD-PARTY-LICENSES.txt';

export interface ThirdPartyLicensesPaths {
  readonly resourcesPath: string;
  readonly appPath: string;
}

// Finds THIRD-PARTY-LICENSES.txt in a packaged build (resources folder) or a local build (out/).
export function findThirdPartyLicensesPath(
  { resourcesPath, appPath }: ThirdPartyLicensesPaths,
  fileExists: (filePath: string) => boolean,
): string | null {
  const candidates = [path.join(resourcesPath, THIRD_PARTY_LICENSES_FILE), path.join(appPath, 'out', THIRD_PARTY_LICENSES_FILE)];
  return candidates.find((candidate) => fileExists(candidate)) ?? null;
}

// Opens THIRD-PARTY-LICENSES.txt in the system viewer.
export async function openThirdPartyLicenses({ system, openPath }: FolderOpener, paths: ThirdPartyLicensesPaths): Promise<void> {
  const filePath = findThirdPartyLicensesPath(paths, system.fileExists);
  if (filePath === null) throw new UserFacingError('errors.about.licensesMissing');
  const message = await openPath(filePath);
  if (message) throw new UserFacingError('errors.about.licensesNotOpened', { message });
}
