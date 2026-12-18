import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { DESKTOP_METHODS, type DesktopGateway } from '../application/ports.ts';

// The preload sets the language and the platform once, when the window opens.
export function createDesktopGateway(devaim: DevaimApi = window.devaim): DesktopGateway {
  return { ...pickDevaimMethods(devaim, DESKTOP_METHODS), appLanguage: devaim.appLanguage, platform: devaim.platform };
}
