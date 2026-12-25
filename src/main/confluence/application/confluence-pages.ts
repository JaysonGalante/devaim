import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation, ConfirmationRequest } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ConfluenceTree, PageNode, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { findPageNode, mapPageTree } from '#shared/page-tree.ts';
import { buildConfluenceMarkdownConverter, listConfluenceImageAttachmentNames } from '../domain/confluence-markdown.ts';
import { buildMirrorPage, convertMarkdownToStorage, parseMirrorPage } from '../domain/confluence-storage.ts';
import { buildIndexMarkdown, computeLocalState, setBaseVersions } from '../domain/page-tree.ts';
import type { ConfluenceCredentials, ConfluenceGateway, ConfluenceMirror, ConfluencePage, MirrorMediaFile, MirrorPage } from './ports.ts';

const MAX_DEPTH = 6;
const MAX_PAGES = 300;

interface ConfluenceDependencies {
  settings: SettingsStore;
  projects: ProjectRepository;
  confluenceMirror: ConfluenceMirror;
  createConfluenceGateway(credentials: ConfluenceCredentials): ConfluenceGateway;
  confirmation: Confirmation;
}

export function readConfluenceTree(
  { confluenceMirror }: Pick<ConfluenceDependencies, 'confluenceMirror'>,
  project: Project,
): ConfluenceTree | null {
  const tree = confluenceMirror.readTree(project);
  if (!tree) return null;
  return {
    ...tree,
    root: mapPageTree(tree.root, (node) => ({
      localState: computeLocalState(node, {
        localContent: confluenceMirror.readPage(project, node.id),
        syncedContent: confluenceMirror.readSyncedPage(project, node.id),
      }),
    })),
  };
}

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

export async function pushConfluencePage(
  dependencies: ConfluenceDependencies,
  projectId: string,
  pageId: string,
): Promise<ConfluenceTree | null> {
  const project = dependencies.projects.fetch(projectId);
  const tree = readConfluenceTree(dependencies, project);
  const node = tree && findPageNode(tree.root, pageId);
  if (!node || node.localState === 'synced') throw new UserFacingError('errors.confluence.nothingToPush');

  const gateway = buildGateway(dependencies);
  const remotePage = await gateway.fetchPage(pageId);
  if (remotePage.version !== node.baseVersion) {
    throw new UserFacingError('errors.confluence.newerVersion');
  }
  const localContent = dependencies.confluenceMirror.readPage(project, pageId) ?? '';
  const { title, markdown } = parseMirrorPage(localContent);
  const pageTitle = title ?? node.title;
  const isConfirmed = await confirmForPage(dependencies, project, pageId, {
    message: text('dri.confluencePages.pushConfirm', { title: pageTitle }),
    details: [
      text('dri.confluencePages.pushDetails', {
        version: remotePage.version,
      }),
      ...(remotePage.lossyElementCount > 0
        ? [text('dri.confluencePages.pushRemovesElements', { count: remotePage.lossyElementCount })]
        : []),
    ],
    confirmLabel: text('dri.confluencePages.pushToConfluence'),
  });
  if (!isConfirmed) return null;

  const version = remotePage.version + 1;
  await gateway.updatePage({ pageId, title: pageTitle, storageBody: convertMarkdownToStorage(markdown), version });
  dependencies.confluenceMirror.writeSyncedPage(project, pageId, localContent);
  dependencies.confluenceMirror.writeTree(project, {
    syncedAt: tree.syncedAt,
    root: mapPageTree(tree.root, (candidate) =>
      candidate.id === pageId ? { title: pageTitle, version, baseVersion: version, localState: undefined } : { localState: undefined },
    ),
  });
  return readConfluenceTree(dependencies, project);
}

export async function discardConfluenceChanges(
  dependencies: ConfluenceDependencies,
  projectId: string,
  pageId: string,
): Promise<ConfluenceTree | null> {
  const project = dependencies.projects.fetch(projectId);
  const tree = dependencies.confluenceMirror.readTree(project);
  const node = tree ? findPageNode(tree.root, pageId) : null;
  if (!node) throw new Error(`Unknown Confluence page ${pageId}.`);
  const isConfirmed = await confirmForPage(dependencies, project, pageId, {
    message: text('dri.confluencePages.discardConfirm', { title: node.title }),
    details: [text('dri.confluencePages.discardDetails')],
    confirmLabel: text('dri.confluencePages.discard'),
  });
  if (!isConfirmed) return null;
  dependencies.confluenceMirror.writePage(project, pageId, dependencies.confluenceMirror.readSyncedPage(project, pageId) ?? '');
  return readConfluenceTree(dependencies, project);
}

// Asks the user, who sees the page behind the question. The agent can write another text meanwhile: the answer is not for it.
async function confirmForPage(
  { confirmation, confluenceMirror }: ConfluenceDependencies,
  project: Project,
  pageId: string,
  request: ConfirmationRequest,
): Promise<boolean> {
  const seenContent = confluenceMirror.readPage(project, pageId);
  if (!(await confirmation.confirm(request))) return false;
  if (confluenceMirror.readPage(project, pageId) !== seenContent) throw new UserFacingError('errors.confluence.changedMeanwhile');
  return true;
}

function buildGateway({ settings, createConfluenceGateway }: ConfluenceDependencies): ConfluenceGateway {
  const { confluenceSiteUrl, confluenceEmail } = settings.fetch();
  return createConfluenceGateway({
    siteUrl: confluenceSiteUrl,
    email: confluenceEmail,
    apiToken: settings.fetchSecret('confluenceApiToken'),
  });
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
