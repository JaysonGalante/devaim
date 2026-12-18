import type { ITheme, Terminal } from '@xterm/xterm';
import { onColorSchemeChanged } from './color-scheme.ts';

const THEME_TOKENS = {
  background: '--bg',
  foreground: '--text',
  cursor: '--text',
  cursorAccent: '--bg',
  selectionBackground: '--terminal-selection',
  black: '--terminal-black',
  red: '--terminal-red',
  green: '--terminal-green',
  yellow: '--terminal-yellow',
  blue: '--terminal-blue',
  magenta: '--terminal-magenta',
  cyan: '--terminal-cyan',
  white: '--terminal-white',
  brightBlack: '--terminal-bright-black',
  brightRed: '--terminal-bright-red',
  brightGreen: '--terminal-bright-green',
  brightYellow: '--terminal-bright-yellow',
  brightBlue: '--terminal-bright-blue',
  brightMagenta: '--terminal-bright-magenta',
  brightCyan: '--terminal-bright-cyan',
  brightWhite: '--terminal-bright-white',
} satisfies Partial<Record<keyof ITheme, string>>;

export function followTerminalTheme(terminal: Terminal): () => void {
  return onColorSchemeChanged(() => {
    terminal.options.theme = buildTerminalTheme();
  });
}

export function buildTerminalTheme(): ITheme {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(Object.entries(THEME_TOKENS).map(([option, token]) => [option, style.getPropertyValue(token).trim()]));
}
