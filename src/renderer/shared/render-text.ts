import { createTextRenderer } from '#shared/i18n/render-text.ts';
import type { Text } from '#shared/i18n/text.ts';
import { getLanguage } from './i18n.ts';

const renderInWindowLanguage = createTextRenderer(getLanguage());

export function renderText(content: Text | string): string {
  return typeof content === 'string' ? content : renderInWindowLanguage(content);
}
