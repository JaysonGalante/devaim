import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

// What the desktop gives the window: the browser, to open a link in, the log of devaim, and the language of the app and
// the platform it runs on, which the window reads when it opens. None keeps anything in the cache.
export const DESKTOP_METHODS = ['openExternal', 'openLogFolder', 'logWindowError'] as const;
export const DESKTOP_VALUES = ['appLanguage', 'platform'] as const;

export type DesktopGateway = Pick<DevaimApi, (typeof DESKTOP_METHODS)[number] | (typeof DESKTOP_VALUES)[number]>;

export const DESKTOP_GATEWAY: InjectionKey<DesktopGateway> = Symbol('DesktopGateway');

// What this computer remembers of the window from one start to the next, such as the folded folders. A value that cannot
// be read or kept is lost without an error: the window then opens as it does the first time.
export interface WindowPreferences {
  read(key: string): string | null;
  // Forgets the value of the key when it is null.
  write(key: string, value: string | null): void;
}

export const WINDOW_PREFERENCES: InjectionKey<WindowPreferences> = Symbol('WindowPreferences');
