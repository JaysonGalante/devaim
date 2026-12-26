import crypto from 'node:crypto';
import { resolveLocalImagePath } from '#shared/local-media.ts';
import { assertPageId } from './confluence-page-id.ts';

export const CONFLUENCE_FOLDER = 'confluence';

const PAGE_IMAGE_PATH = new RegExp(`^${CONFLUENCE_FOLDER}/media/(\\d+)/([^/]+)$`);
const ANY_NAME = /./;
const NAME_HASH_LENGTH = 8;
// The limit of the file systems.
const MAX_NAME_BYTES = 255;

// An image of the copy of a page: a file of the folder that this page has for its images.
export interface PageImage {
  pageId: string;
  fileName: string;
}

// The folder of the images of a page, in the .devaim folder.
export function buildPageImageFolder(pageId: string): string {
  assertPageId(pageId);
  return `${CONFLUENCE_FOLDER}/media/${pageId}`;
}

export function buildPageImagePath({ pageId, fileName }: PageImage): string {
  if (!fileName || fileName === '.' || fileName === '..' || /[/\\]/.test(fileName)) {
    throw new Error(`Invalid Confluence media filename ${fileName}.`);
  }
  return `${buildPageImageFolder(pageId)}/${fileName}`;
}

// The link to an image from the copy of its page.
export function buildPageImageLink({ pageId, fileName }: PageImage): string {
  const encodedName = encodeURIComponent(fileName).replaceAll('(', '%28').replaceAll(')', '%29');
  return `../media/${pageId}/${encodedName}`;
}

// The image that a page shows, given its source there. Null for any other image, such as one of the web.
export function findPageImage(source: string): PageImage | null {
  const path = resolveLocalImagePath(source, { baseSubpath: `${CONFLUENCE_FOLDER}/pages`, extensionPattern: ANY_NAME });
  return path === null ? null : parsePageImagePath(path);
}

// The image at a path of the .devaim folder, null when it is not in the folder of a page.
export function parsePageImagePath(path: string): PageImage | null {
  const [, pageId, fileName] = PAGE_IMAGE_PATH.exec(path) ?? [];
  return pageId && fileName ? { pageId, fileName } : null;
}

// The name of the file that holds the copy of an attachment, empty when no file can have it.
export function buildAttachmentFileName(attachmentName: string): string {
  const fileName = attachmentName
    .replace(/[/\\\u0000-\u001f]+/g, '-')
    .replace(/^\.+/, '')
    .trim();
  return Buffer.byteLength(fileName) > MAX_NAME_BYTES ? '' : fileName;
}

export function hashImageContent(content: Uint8Array): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

// flow.png becomes flow-3f2a9c1d.png: two images of the same name have the same content.
export function addHashToName(fileName: string, content: Uint8Array): string {
  return fileName.replace(/(\.[^.]*)$/, `-${hashImageContent(content).slice(0, NAME_HASH_LENGTH)}$1`);
}
