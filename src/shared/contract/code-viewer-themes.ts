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
