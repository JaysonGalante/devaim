import { isImageContent } from '#main/projects/domain/document-image.ts';
import type { PageNode, Project } from '#shared/contract';
import { UserFacingError, describeError } from '#shared/errors.ts';
import { isWebImage, listImageSources } from '../domain/confluence-storage.ts';
import { buildAttachmentFileName, buildPageImageFolder, findPageImage, hashImageContent } from '../domain/page-image.ts';
import { listStorageImages } from '../domain/storage-image.ts';
import type { ConfluenceAttachment, ConfluenceGateway, ConfluenceMirror, PageImageFile } from './ports.ts';

const WEB_IMAGE = /^https?:\/\//i;
// An image can hold its content in its source, which is then very long.
const MAX_SOURCE_LENGTH = 80;

export interface PushedImages {
  // The hash of each image that the page shows, by the name of its file.
  hashes: Record<string, string>;
  // Those that Confluence does not have as they are here.
  toSend: ImageToSend[];
}

interface ImageToSend {
  image: PageImageFile;
  hash: string;
  // The one that it replaces, null when it is new on Confluence.
  attachment: ConfluenceAttachment | null;
}

// The images to send with a page. Fails when one cannot be: a file elsewhere on the computer, a file that is no image, or an
// image that would replace one that the user never saw.
export async function findPushedImages(
  { gateway, confluenceMirror }: { gateway: ConfluenceGateway; confluenceMirror: ConfluenceMirror },
  project: Project,
  { node, markdown, remoteBody }: { node: PageNode; markdown: string; remoteBody: string },
): Promise<PushedImages> {
  const images = readShownImages(confluenceMirror, project, { pageId: node.id, markdown, remoteBody });
  const hashedImages = images.map((image) => ({ image, hash: hashImageContent(image.content) }));
  const hashes = Object.fromEntries(hashedImages.map(({ image, hash }) => [image.fileName, hash]));
  const changedImages = hashedImages.filter(({ image, hash }) => hash !== node.imageHashes?.[image.fileName]);
  if (changedImages.length === 0) return { hashes, toSend: [] };

  const toSend: ImageToSend[] = [];
  const attachments = await gateway.fetchPageAttachments(node.id);
  for (const { image, hash } of changedImages) {
    const attachment = attachments.find(({ title }) => buildAttachmentFileName(title) === image.fileName) ?? null;
    const remoteHash = attachment && hashImageContent(await gateway.downloadAttachment(attachment.downloadLink));
    if (remoteHash === hash) continue;
    if (remoteHash !== null && remoteHash !== node.imageHashes?.[image.fileName]) {
      throw new UserFacingError('errors.confluence.otherImage', { image: image.fileName });
    }
    if (!isImageContent(image.content)) throw new UserFacingError('errors.confluence.notAnImage', { image: image.fileName });
    toSend.push({ image, hash, attachment });
  }
  return { hashes, toSend };
}

export async function sendImage(gateway: ConfluenceGateway, { image, attachment }: ImageToSend): Promise<void> {
  const { pageId, fileName, content } = image;
  try {
    await gateway.uploadAttachment({ pageId, attachmentId: attachment?.id ?? null, title: attachment?.title ?? fileName, content });
  } catch (error) {
    throw new UserFacingError('errors.confluence.imageNotSent', { image: fileName, error: describeError(error) });
  }
}

// Each image once, though the page can write its link in several ways.
function readShownImages(
  confluenceMirror: ConfluenceMirror,
  project: Project,
  { pageId, markdown, remoteBody }: { pageId: string; markdown: string; remoteBody: string },
): PageImageFile[] {
  const remoteImages = listStorageImages(remoteBody);
  const isRemoteFile = (fileName: string) =>
    remoteImages.some(({ attachmentName }) => attachmentName !== null && buildAttachmentFileName(attachmentName) === fileName);
  const images = new Map<string, PageImageFile>();

  for (const source of listImageSources(markdown)) {
    if (WEB_IMAGE.test(source) || remoteImages.some((image) => isWebImage(image, source))) continue;
    const image = findPageImage(source);
    const content = image?.pageId === pageId ? confluenceMirror.readImage(project, image) : null;
    if (image && content) images.set(image.fileName, { ...image, content });
    else if (image?.pageId !== pageId || !isRemoteFile(image.fileName)) {
      throw new UserFacingError('errors.confluence.imageNotInFolder', {
        image: source.length > MAX_SOURCE_LENGTH ? `${source.slice(0, MAX_SOURCE_LENGTH)}…` : source,
        folder: `.devaim/${buildPageImageFolder(pageId)}/`,
      });
    }
  }
  return [...images.values()];
}
