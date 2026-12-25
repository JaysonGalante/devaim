import { decodeHTMLStrict } from 'entities';

export function escapeMarkup(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function escapeAttribute(value: string): string {
  return escapeMarkup(value).replaceAll('"', '&quot;');
}

// Confluence names many characters, such as &rsquo; and &eacute;.
export function decodeMarkup(value: string): string {
  return decodeHTMLStrict(value);
}
