import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const CODE_VIEWER_THEME_METHODS = [
  'listSavedCodeViewerThemes',
  'saveCodeViewerTheme',
  'resetCodeViewerTheme',
  'createCodeViewerTheme',
  'deleteCodeViewerTheme',
  'importCodeViewerTheme',
  'exportCodeViewerTheme',
] as const;

export type CodeViewerThemeGateway = Pick<DevaimApi, (typeof CODE_VIEWER_THEME_METHODS)[number]>;

export const CODE_VIEWER_THEME_GATEWAY: InjectionKey<CodeViewerThemeGateway> = Symbol('CodeViewerThemeGateway');
