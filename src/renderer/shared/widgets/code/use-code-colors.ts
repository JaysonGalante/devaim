import { type Ref, computed } from 'vue';
import type { CodeViewerTheme } from '#shared/contract';
import { type CodeColors, buildCodeColors } from './code-colors.ts';

// The colors to draw the code with, to bind to the style of what holds it.
export function useCodeColors(theme: () => CodeViewerTheme): Readonly<Ref<CodeColors>> {
  return computed(() => buildCodeColors(theme()));
}
