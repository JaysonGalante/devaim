import { decodeMarkup, escapeAttribute, escapeMarkup } from './markup.ts';

const CDATA_SECTION = /<!\[CDATA\[[\s\S]*?\]\]>/g;
const IMAGE = /<ac:image\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/ac:image>/gi;
const ATTACHMENT_NAME = /<ri:attachment\b[^>]*?\bri:filename=(["'])([\s\S]*?)\1/i;
const URL_VALUE = /<ri:url\b[^>]*?\bri:value=(["'])([\s\S]*?)\1/i;
const CAPTION = /<ac:caption\b[^>]*>([\s\S]*?)<\/ac:caption>/i;
const ALT = /\s*\bac:alt=(["'])([\s\S]*?)\1/i;
const TAG = /<[^>]+>/g;
// The version that the attachment had when Confluence last saved the page. It writes it again on each save.
const SAVED_VERSION = /\s+ri:version-at-save=(["'])[^"']*\1/gi;

// An image of a page, as Confluence stores it: an attachment, or an image of the web.
export interface StorageImage {
  readonly attachmentName: string | null;
  readonly url: string | null;
  // Empty when it has none.
  readonly alt: string;
  readonly caption: string;
  // The markup of the rest, such as its size and its border.
  readonly attributes: string;
  readonly content: string;
  readonly captionMarkup: string;
}

// The images of a page, in its order, but those that a code block shows as text.
export function listStorageImages(storageBody: string): StorageImage[] {
  return [...storageBody.replace(CDATA_SECTION, '').matchAll(IMAGE)].map(([, attributes = '', inner = '']) =>
    parseStorageImage(attributes, inner),
  );
}

export function replaceStorageImages(storageBody: string, replace: (image: StorageImage) => string): string {
  return storageBody.replace(IMAGE, (_image, attributes: string, inner: string) => replace(parseStorageImage(attributes, inner)));
}

// The text of an image in the copy of its page, for a reader who does not see it.
export function describeStorageImage({ alt, caption, attachmentName }: StorageImage): string {
  return alt || caption || (attachmentName ?? '');
}

// An image that devaim adds to a page.
export function createStorageImage(source: Pick<StorageImage, 'attachmentName' | 'url'>): StorageImage {
  const content =
    source.attachmentName === null
      ? `<ri:url ri:value="${escapeAttribute(source.url ?? '')}" />`
      : `<ri:attachment ri:filename="${escapeAttribute(source.attachmentName)}" />`;
  return { ...source, alt: '', caption: '', attributes: '', content, captionMarkup: '' };
}

// The caption keeps its markup, such as a link, while its text is the same.
export function changeStorageImage(image: StorageImage, { alt, caption }: { alt: string; caption: string }): StorageImage {
  return {
    ...image,
    alt: alt === describeStorageImage(image) ? image.alt : alt,
    caption,
    captionMarkup: caption === image.caption ? image.captionMarkup : buildCaption(caption),
  };
}

export function buildStorageImage({ alt, attributes, content, captionMarkup }: StorageImage): string {
  const altAttribute = alt ? ` ac:alt="${escapeAttribute(alt)}"` : '';
  return `<ac:image${attributes}${altAttribute}>${content}${captionMarkup}</ac:image>`;
}

function parseStorageImage(attributes: string, inner: string): StorageImage {
  const captionMarkup = CAPTION.exec(inner)?.[0] ?? '';
  return {
    attachmentName: readValue(ATTACHMENT_NAME, inner) || null,
    url: readValue(URL_VALUE, inner) || null,
    alt: readValue(ALT, attributes),
    caption: decodeMarkup((CAPTION.exec(inner)?.[1] ?? '').replace(TAG, ' '))
      .replace(/\s+/g, ' ')
      .trim(),
    attributes: attributes.replace(ALT, '').trimEnd(),
    content: inner.replace(captionMarkup, '').replace(SAVED_VERSION, ''),
    captionMarkup,
  };
}

function readValue(pattern: RegExp, markup: string): string {
  return decodeMarkup(pattern.exec(markup)?.[2] ?? '').trim();
}

function buildCaption(caption: string): string {
  return caption && `<ac:caption>${escapeMarkup(caption)}</ac:caption>`;
}
