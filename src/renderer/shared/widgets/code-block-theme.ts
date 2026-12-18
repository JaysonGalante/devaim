import { oneDark } from '@codemirror/theme-one-dark';
import type { Crepe } from '@milkdown/crepe';
import { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror';
import { isDarkScheme, onColorSchemeChanged } from './color-scheme.ts';

export function followCodeBlockTheme(crepe: Crepe): () => void {
  return onColorSchemeChanged(() => {
    crepe.editor.action(setCodeMirrorTheme(buildCodeBlockTheme()));
  });
}

export function buildCodeBlockTheme() {
  return isDarkScheme() ? oneDark : [];
}
