import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

// What the desktop gives the window: the browser, to open a link in, and the language of the app and the platform it
// runs on, which the window reads when it opens. None keeps anything in the cache.
export const DESKTOP_METHODS = ['openExternal'] as const;
export const DESKTOP_VALUES = ['appLanguage', 'platform'] as const;

export type DesktopGateway = Pick<DevaimApi, (typeof DESKTOP_METHODS)[number] | (typeof DESKTOP_VALUES)[number]>;

export const DESKTOP_GATEWAY: InjectionKey<DesktopGateway> = Symbol('DesktopGateway');
