import type { CodeViewerTheme } from '#shared/contract';
import { DARK_THEMES } from './dark-themes.ts';
import { DEVAIM_DARK, DEVAIM_LIGHT } from './devaim-themes.ts';
import { LIGHT_THEMES } from './light-themes.ts';

// The themes that devaim ships, in the order of the list: the dark ones, then the light ones, those of devaim first.
export const BUILT_IN_THEMES: readonly CodeViewerTheme[] = [DEVAIM_DARK, ...DARK_THEMES, DEVAIM_LIGHT, ...LIGHT_THEMES];
