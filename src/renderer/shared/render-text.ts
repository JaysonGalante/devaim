import { createTextRenderer } from '#shared/i18n/render-text.ts';
import type { Text } from '#shared/i18n/text.ts';
import { getLanguage } from './i18n.ts';

// Built on first use: the language comes with the window data, which index.ts connects after this module loads.
let renderInWindowLanguage: ((content: Text) => string) | null = null;

export function renderText(content: Text | string): string {
  if (typeof content === 'string') return content;
  renderInWindowLanguage ??= createTextRenderer(getLanguage());
  return renderInWindowLanguage(content);
}
