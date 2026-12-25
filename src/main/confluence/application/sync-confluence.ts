import type { ConfluenceTree, PageNode } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { findPageNode } from '#shared/page-tree.ts';
import { buildConfluenceMarkdownConverter, listConfluenceImageAttachmentNames } from '../domain/confluence-markdown.ts';
import { buildMirrorPage } from '../domain/confluence-storage.ts';
import { buildIndexMarkdown, setBaseVersions } from '../domain/page-tree.ts';
import { type ConfluenceDependencies, buildGateway, readConfluenceTree } from './confluence-pages.ts';
import type { ConfluenceGateway, ConfluencePage, MirrorMediaFile, MirrorPage } from './ports.ts';

const MAX_DEPTH = 6;
const MAX_PAGES = 300;

export async function syncConfluence(dependencies: ConfluenceDependencies, projectId: string): Promise<ConfluenceTree | null> {
  const project = dependencies.projects.fetch(projectId);
  if (!project.confluencePageId) throw new UserFacingError('errors.confluence.noLinkedPage');
  const gateway = buildGateway(dependencies);
  const pages: ConfluencePage[] = [];
  const remoteRoot = await fetchPageTree(gateway, project.confluencePageId, { depth: 0, pages });
  const imagesByPageId = new Map<string, PageImages>();
  for (const page of pages) imagesByPageId.set(page.id, await downloadPageImages(gateway, page));
  // The agent and the user write in the pages meanwhile. Nothing waits from here on, so no local change is missed.
  const previousTree = readConfluenceTree(dependencies, project);
  const convertToMarkdown = buildConfluenceMarkdownConverter();
  const baseVersions = new Map<string, number>();
  const media: MirrorMediaFile[] = [];
  const preserveMediaPageIds: string[] = [];
  const mirrorPages: MirrorPage[] = [];
  for (const page of pages) {
    const images = imagesByPageId.get(page.id);
    const markdown = convertToMarkdown(page.storageBody, {
      resolveAttachment: (fileName) => images?.links.get(fileName) ?? null,
    });
    const remoteContent = buildMirrorPage({ title: page.title, url: page.url, markdown });
    const localContent = dependencies.confluenceMirror.readPage(project, page.id);
    const previousNode = previousTree ? findPageNode(previousTree.root, page.id) : null;
    // A page that the last list does not hold can have a text here: it left Confluence and is back. A sync that stopped half
    // way can have written a page and not its synced version: that is no local change.
    if (localContent !== null && localContent !== remoteContent && previousNode?.localState !== 'synced') {
      baseVersions.set(page.id, previousNode?.baseVersion ?? page.version);
      preserveMediaPageIds.push(page.id);
      mirrorPages.push({
        id: page.id,
        content: localContent,
        syncedContent: dependencies.confluenceMirror.readSyncedPage(project, page.id) ?? remoteContent,
      });
      continue;
    }
    media.push(...(images?.files ?? []));
    baseVersions.set(page.id, page.version);
    mirrorPages.push({ id: page.id, content: remoteContent, syncedContent: remoteContent });
  }
  const root = setBaseVersions(remoteRoot, baseVersions);
  dependencies.confluenceMirror.replaceMirror(project, {
    tree: { syncedAt: new Date().toISOString(), root },
    index: buildIndexMarkdown(root),
    pages: mirrorPages,
    media,
    preserveMediaPageIds,
  });
  return readConfluenceTree(dependencies, project);
}

interface PageImages {
  files: MirrorMediaFile[];
  // The link to the copy of each image from the copy of its page, by the name of its attachment.
  links: Map<string, string>;
}

async function downloadPageImages(gateway: ConfluenceGateway, page: ConfluencePage): Promise<PageImages> {
  const images: PageImages = { files: [], links: new Map() };
  const referencedNames = listConfluenceImageAttachmentNames(page.storageBody);
  if (referencedNames.length === 0) return images;
  const attachments = await gateway.fetchPageAttachments(page.id).catch((error: unknown) => {
    throwNoAnswer(error);
    return [];
  });
  for (const name of referencedNames) {
    const attachment =
      attachments.find((item) => item.title === name) ?? attachments.find((item) => item.title.toLowerCase() === name.toLowerCase());
    if (!attachment) continue;
    const safeFileName = sanitizeAttachmentFileName(attachment.title);
    if (!safeFileName) continue;
    try {
      const content = await gateway.downloadAttachment(attachment.downloadLink);
      images.files.push({ pageId: page.id, fileName: safeFileName, content });
      const encodedName = encodeURIComponent(safeFileName).replaceAll('(', '%28').replaceAll(')', '%29');
      images.links.set(name, `../media/${page.id}/${encodedName}`);
    } catch (error) {
      // Keep syncing remaining attachments and pages if one attachment cannot be downloaded.
      throwNoAnswer(error);
    }
  }
  return images;
}

// When Confluence does not answer, each other image would wait as long. The sync stops, and the copy that is there stays.
function throwNoAnswer(error: unknown): void {
  if (error instanceof UserFacingError && error.text.key === 'errors.confluence.noAnswer') throw error;
}

function sanitizeAttachmentFileName(fileName: string): string {
  const cleaned = fileName
    .replace(/[/\\\u0000-\u001f]+/g, '-')
    .replace(/^\.+/, '')
    .trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : '';
}

async function fetchPageTree(
  gateway: ConfluenceGateway,
  pageId: string,
  { depth, pages }: { depth: number; pages: ConfluencePage[] },
): Promise<PageNode> {
  const page = await gateway.fetchPage(pageId);
  pages.push(page);
  const childIds = depth < MAX_DEPTH ? await gateway.fetchChildPageIds(pageId) : [];
  const children: PageNode[] = [];
  for (const childId of childIds) {
    if (pages.length >= MAX_PAGES) break;
    children.push(await fetchPageTree(gateway, childId, { depth: depth + 1, pages }));
  }
  return {
    id: page.id,
    title: page.title,
    url: page.url,
    version: page.version,
    baseVersion: page.version,
    lossyElementCount: page.lossyElementCount,
    children,
  };
}
