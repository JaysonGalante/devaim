import { UserFacingError } from '#shared/errors.ts';
import type { MessageKey } from '#shared/i18n/text.ts';
import type { SystemGateway } from './system.ts';

export interface FolderOpener {
  system: Pick<SystemGateway, 'fileExists'>;
  // Gives the error of the system, or an empty string.
  openPath(folder: string): Promise<string>;
}

// Shows a folder in the file manager. On Linux, Electron gives no error for a folder that is gone: goneKey says it.
export async function openFolder({ system, openPath }: FolderOpener, folder: string, goneKey: MessageKey): Promise<void> {
  if (!system.fileExists(folder)) throw new UserFacingError(goneKey, { folder });
  const message = await openPath(folder);
  if (message) throw new UserFacingError('errors.projects.folderNotOpened', { folder, message });
}
