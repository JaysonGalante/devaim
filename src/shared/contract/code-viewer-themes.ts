// What a theme of the code viewer gives a color to, besides the plain text: the kinds of words of a language.
export const CODE_VIEWER_TOKEN_KEYS = [
  'keyword',
  'string',
  'number',
  'comment',
  'function',
  'type',
  'variable',
  'property',
  'operator',
  'punctuation',
  'tag',
  'attribute',
  'constant',
  'regexp',
  'meta',
] as const;

export type CodeViewerTokenKey = (typeof CODE_VIEWER_TOKEN_KEYS)[number];

// The colors of a theme, each as #rrggbb, #rrggbbaa, rgb() or rgba(). The backgrounds of the lines and the tint of the line under
// the pointer or the keyboard go over the background: they can be translucent.
export interface CodeViewerPalette {
  background: string;
  foreground: string;
  // The column of the line numbers.
  gutterBackground: string;
  gutterForeground: string;
  lineHighlight: string;
  addedBackground: string;
  addedSign: string;
  removedBackground: string;
  removedSign: string;
  // The lines that say where a part of the diff is in the file.
  hunkBackground: string;
  hunkForeground: string;
  tokens: Record<CodeViewerTokenKey, string>;
}

export type CodeViewerSurfaceKey = Exclude<keyof CodeViewerPalette, 'tokens'>;

// The colors of a theme besides those of the words.
export const CODE_VIEWER_SURFACE_KEYS = Object.keys({
  background: true,
  foreground: true,
  gutterBackground: true,
  gutterForeground: true,
  lineHighlight: true,
  addedBackground: true,
  addedSign: true,
  removedBackground: true,
  removedSign: true,
  hunkBackground: true,
  hunkForeground: true,
} satisfies Record<CodeViewerSurfaceKey, true>) as CodeViewerSurfaceKey[];

// A theme of the code viewer. The id is that of the settings, and tells the theme from the others.
export interface CodeViewerTheme {
  id: string;
  name: string;
  // Whether its background is dark or light.
  appearance: 'dark' | 'light';
  palette: CodeViewerPalette;
}

export const MAX_CODE_VIEWER_THEME_NAME_LENGTH = 60;

// A theme that the user makes. devaim gives it its id.
export type NewCodeViewerTheme = Omit<CodeViewerTheme, 'id'>;

// A theme that the user has just made or imported, and all those that they made or changed.
export interface AddedCodeViewerTheme {
  id: string;
  name: string;
  themes: CodeViewerTheme[];
}

// Stands for the theme of devaim that goes with the theme of the window: Devaim Dark or Devaim Light.
export const AUTO_CODE_VIEWER_THEME_ID = 'auto';
