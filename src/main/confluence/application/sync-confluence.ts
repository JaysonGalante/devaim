import type { ConfluenceTree, PageNode, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { findPageNode } from '#shared/page-tree.ts';
import { buildConfluenceMarkdownConverter } from '../domain/confluence-markdown.ts';
import { buildMirrorPage, countLostElements } from '../domain/confluence-storage.ts';
import { buildAttachmentFileName, buildPageImageLink, hashImageContent } from '../domain/page-image.ts';
import { type PageBase, buildIndexMarkdown, setPageBases } from '../domain/page-tree.ts';
import { listStorageImages } from '../domain/storage-image.ts';
import { type ConfluenceDependencies, buildGateway, readConfluenceTree } from './confluence-pages.ts';
import type { ConfluenceGateway, ConfluenceMirror, ConfluencePage, MirrorPage, PageImageFile } from './ports.ts';
import { listRedrawnImages } from './redrawn-images.ts';

const MAX_DEPTH = 6;
const MAX_PAGES = 300;
const FIRST_HEADING = /^# (.+)$/m;

interface PageImages {
  files: PageImageFile[];
  // The link to the copy of each image from the copy of its page, by the name of its attachment.
  links: Map<string, string>;
}

interface PageDownload {
  page: ConfluencePage;
  images: PageImages;
}

export async function syncConfluence(dependencies: ConfluenceDependencies, projectId: string): Promise<ConfluenceTree | null> {
  const project = dependencies.projects.fetch(projectId);
  if (!project.confluencePageId) throw new UserFacingError('errors.confluence.noLinkedPage');
  const gateway = buildGateway(dependencies);
  const pages: ConfluencePage[] = [];
  const remoteRoot = await fetchPageTree(gateway, project.confluencePageId, { depth: 0, pages });
  const downloads: PageDownload[] = [];
  for (const page of pages) downloads.push({ page, images: await downloadPageImages(gateway, page) });
  // The agent and the user write in the pages meanwhile. Nothing waits from here on, so no local change is missed.
  const previousTree = dependencies.confluenceMirror.readTree(project);
  const convertToMarkdown = buildConfluenceMarkdownConverter();
  const copies = downloads.map(({ page, images }) => {
    const markdown = convertToMarkdown(page.storageBody, { resolveAttachment: (fileName) => images.links.get(fileName) ?? null });
    const previousNode = previousTree ? findPageNode(previousTree.root, page.id) : null;
    return copyPage(dependencies.confluenceMirror, project, { page, images, markdown, previousNode });
  });
  const leftPages = findLeftPages(dependencies.confluenceMirror, project, { previousTree, remoteIds: new Set(pages.map(({ id }) => id)) });
  const remoteTree = setPageBases(remoteRoot, new Map(copies.map(({ mirrorPage, base }) => [mirrorPage.id, base])));
  // The page that was over one that left can be gone too: they all go under the root.
  const root = { ...remoteTree, children: [...remoteTree.children, ...leftPages.map(({ node }) => node)] };
  dependencies.confluenceMirror.replaceMirror(project, {
    tree: { syncedAt: new Date().toISOString(), root },
    index: buildIndexMarkdown(root),
    pages: [...copies, ...leftPages].map(({ mirrorPage }) => mirrorPage),
  });
  return readConfluenceTree(dependencies, project);
}

// What a sync writes for a page: what Confluence holds, or what is here when the user or the agent changed it. A sync that
// stopped half way can have written a text and not its synced version, or an image and not its hash. They are as on
// Confluence, so they are no local change.
function copyPage(
  confluenceMirror: ConfluenceMirror,
  project: Project,
  { page, images, markdown, previousNode }: PageDownload & { markdown: string; previousNode: PageNode | null },
): { mirrorPage: MirrorPage; base: PageBase } {
  const remoteContent = buildMirrorPage({ title: page.title, url: page.url, markdown });
  const localContent = confluenceMirror.readPage(project, page.id);
  const syncedContent = confluenceMirror.readSyncedPage(project, page.id);
  const lossyElementCount = countLostElements(page.storageBody, (attachmentName) => images.links.has(attachmentName));
  const imageHashes = Object.fromEntries(images.files.map(({ fileName, content }) => [fileName, hashImageContent(content)]));

  const isTextLocal = localContent !== null && localContent !== syncedContent && localContent !== remoteContent;
  const hasLocalImage = listRedrawnImages(confluenceMirror, project, previousNode).some(
    ({ fileName, hash }) => hash !== imageHashes[fileName],
  );
  if (isTextLocal || hasLocalImage) {
    return {
      mirrorPage: { id: page.id, content: localContent ?? remoteContent, syncedContent: syncedContent ?? remoteContent },
      base: {
        baseVersion: previousNode?.baseVersion ?? page.version,
        lossyElementCount: previousNode?.lossyElementCount ?? lossyElementCount,
        imageHashes: previousNode?.imageHashes,
      },
    };
  }
  return {
    mirrorPage: { id: page.id, content: remoteContent, syncedContent: remoteContent, images: images.files },
    base: { baseVersion: page.version, lossyElementCount, imageHashes },
  };
}

// The pages with local changes that Confluence no longer lists under the linked page. Someone deleted or moved them, or they
// are past the limits of a sync. The others go with the sync, which writes only the pages it is given.
function findLeftPages(
  confluenceMirror: ConfluenceMirror,
  project: Project,
  { previousTree, remoteIds }: { previousTree: ConfluenceTree | null; remoteIds: ReadonlySet<string> },
): Array<{ node: PageNode; mirrorPage: MirrorPage }> {
  const missingIds = confluenceMirror.listPageIds(project).filter((id) => !remoteIds.has(id));
  return missingIds.flatMap((id) => {
    const content = confluenceMirror.readPage(project, id) ?? '';
    const syncedContent = confluenceMirror.readSyncedPage(project, id);
    const previousNode = previousTree ? findPageNode(previousTree.root, id) : null;
    const hasLocalChange = content !== syncedContent || listRedrawnImages(confluenceMirror, project, previousNode).length > 0;
    if (!hasLocalChange) return [];
    const node = { ...(previousNode ?? buildForgottenNode(id, content)), hasLeft: true, children: [] };
    return [{ node, mirrorPage: { id, content, syncedContent: syncedContent ?? '' } }];
  });
}

// A page that left with no local change, so the tree forgot it, and that the editor or the agent wrote again since. Nothing
// tells which version its text started from: with version 0, it is in conflict if a later sync finds the page again.
function buildForgottenNode(id: string, content: string): PageNode {
  const [, title = id] = FIRST_HEADING.exec(content) ?? [];
  return { id, title, url: '', version: 0, baseVersion: 0, lossyElementCount: 0, children: [] };
}

async function downloadPageImages(gateway: ConfluenceGateway, page: ConfluencePage): Promise<PageImages> {
  const images: PageImages = { files: [], links: new Map() };
  const referencedNames = new Set(listStorageImages(page.storageBody).flatMap(({ attachmentName }) => attachmentName ?? []));
  if (referencedNames.size === 0) return images;
  const attachments = await gateway.fetchPageAttachments(page.id).catch((error: unknown) => {
    throwNoAnswer(error);
    return [];
  });
  for (const name of referencedNames) {
    const attachment =
      attachments.find((item) => item.title === name) ?? attachments.find((item) => item.title.toLowerCase() === name.toLowerCase());
    if (!attachment) continue;
    const image = { pageId: page.id, fileName: buildAttachmentFileName(attachment.title) };
    if (!image.fileName) continue;
    try {
      const content = await gateway.downloadAttachment(attachment.downloadLink);
      images.files.push({ ...image, content });
      images.links.set(name, buildPageImageLink(image));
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
    lossyElementCount: 0,
    children,
  };
}
