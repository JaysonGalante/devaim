import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { CODE_VIEWER_THEME_METHODS, type CodeViewerThemeGateway } from '../application/ports.ts';

export function createCodeViewerThemeGateway(devaim: DevaimApi = window.devaim): CodeViewerThemeGateway {
  return pickDevaimMethods(devaim, CODE_VIEWER_THEME_METHODS);
}
