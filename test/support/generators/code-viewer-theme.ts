import type { CodeViewerTheme } from '#shared/contract';
import { DEVAIM_DARK } from '#shared/code-viewer-themes/devaim-themes.ts';
import { generateNumber } from './sequence.ts';

// A theme that the user made, in the colors of Devaim Dark.
export function generateCodeViewerTheme(overrides: Partial<CodeViewerTheme> = {}): CodeViewerTheme {
  const number = generateNumber();
  return { ...DEVAIM_DARK, id: `my-theme-${number}`, name: `My theme ${number}`, ...overrides };
}
