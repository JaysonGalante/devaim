import { shell } from 'electron';
import { UserFacingError } from '../../../shared/errors.ts';

const WEB_PROTOCOLS = ['https:', 'http:'];

export function isWebUrl(url: string): boolean {
  try {
    return WEB_PROTOCOLS.includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isWebUrl(url)) throw new UserFacingError('Only web links open outside the app.');
  await shell.openExternal(url);
}
