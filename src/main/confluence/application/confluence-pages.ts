import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ConfluenceTree, PageNode, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { findPageNode, mapPageTree } from '#shared/page-tree.ts';
import { convertMarkdownToStorage, parseMirrorPage } from '../domain/confluence-storage.ts';
import { computeLocalState } from '../domain/page-tree.ts';
import type { ConfluenceCredentials, ConfluenceGateway, ConfluenceMirror } from './ports.ts';
import { type PushedImages, findPushedImages, sendImage } from './push-page-images.ts';
import { listRedrawnImages } from './redrawn-images.ts';

export interface ConfluenceDependencies {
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
        hasRedrawnImage: listRedrawnImages(confluenceMirror, project, node).length > 0,
      }),
    })),
  };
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
  if (node.localState === 'left') throw new UserFacingError('errors.confluence.pageLeft');

  const gateway = buildGateway(dependencies);
  const seen = await readPagePush(dependencies, gateway, { project, node });
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('dri.confluencePages.pushConfirm', { title: seen.title }),
    details: [
      text('dri.confluencePages.pushDetails', { version: node.baseVersion }),
      ...(seen.images.toSend.length > 0 ? [text('dri.confluencePages.pushSendsImages', { count: seen.images.toSend.length })] : []),
      ...(node.lossyElementCount > 0 ? [text('dri.confluencePages.pushRemovesElements', { count: node.lossyElementCount })] : []),
    ],
    confirmLabel: text('dri.confluencePages.pushToConfluence'),
  });
  if (!isConfirmed) return null;
  // The page can change behind the question, here and on Confluence. The user answers for what it was.
  const push = await readPagePush(dependencies, gateway, { project, node });
  if (push.fingerprint !== seen.fingerprint) throw new UserFacingError('errors.confluence.changedMeanwhile');
  await sendPage(dependencies, gateway, { project, node, push });
  return readConfluenceTree(dependencies, project);
}

// Sends the images, then the page that shows them. The tree learns each step as it is done: when one fails, the next push goes
// on from what Confluence then has.
async function sendPage(
  dependencies: ConfluenceDependencies,
  gateway: ConfluenceGateway,
  { project, node, push }: { project: Project; node: PageNode; push: PagePush },
): Promise<void> {
  for (const imageToSend of push.images.toSend) {
    await sendImage(gateway, imageToSend);
    const { image, hash } = imageToSend;
    changeNode(dependencies, project, node.id, ({ imageHashes }) => ({
      imageHashes: imageHashes && { ...imageHashes, [image.fileName]: hash },
    }));
  }
  const version = node.baseVersion + 1;
  const storageBody = convertMarkdownToStorage(push.markdown, { remoteBody: push.remoteBody, imageHashes: node.imageHashes });
  await gateway.updatePage({ pageId: node.id, title: push.title, storageBody, version });
  dependencies.confluenceMirror.writeSyncedPage(project, node.id, push.localContent);
  changeNode(dependencies, project, node.id, (current) => ({
    title: push.title,
    version,
    baseVersion: version,
    lossyElementCount: 0,
    // A copy made before devaim kept the hashes still lacks the captions: it waits for a sync to have both.
    imageHashes: current.imageHashes && { ...omitRedrawnImages(dependencies, project, current), ...push.images.hashes },
  }));
}

interface PagePush {
  title: string;
  markdown: string;
  localContent: string;
  images: PushedImages;
  // Of the text and the images of the page here, to tell whether they changed.
  fingerprint: string;
  remoteBody: string;
}

async function readPagePush(
  { confluenceMirror }: ConfluenceDependencies,
  gateway: ConfluenceGateway,
  { project, node }: { project: Project; node: PageNode },
): Promise<PagePush> {
  const { version, storageBody: remoteBody } = await gateway.fetchPage(node.id);
  if (version !== node.baseVersion) throw new UserFacingError('errors.confluence.newerVersion');
  const localContent = confluenceMirror.readPage(project, node.id) ?? '';
  const { title, markdown } = parseMirrorPage(localContent);
  const images = await findPushedImages({ gateway, confluenceMirror }, project, { node, markdown, remoteBody });
  const fingerprint = JSON.stringify([localContent, images.hashes]);
  return { title: title ?? node.title, markdown, localContent, images, fingerprint, remoteBody };
}

function changeNode(
  { confluenceMirror }: ConfluenceDependencies,
  project: Project,
  pageId: string,
  change: (node: PageNode) => Partial<PageNode>,
): void {
  const tree = confluenceMirror.readTree(project);
  if (!tree) return;
  confluenceMirror.writeTree(project, { ...tree, root: mapPageTree(tree.root, (node) => (node.id === pageId ? change(node) : {})) });
}

// The hashes of the images that are as Confluence has them. One drawn again that the page no longer shows is no change of it.
function omitRedrawnImages({ confluenceMirror }: ConfluenceDependencies, project: Project, node: PageNode): Record<string, string> {
  const redrawnNames = listRedrawnImages(confluenceMirror, project, node).map(({ fileName }) => fileName);
  return Object.fromEntries(Object.entries(node.imageHashes ?? {}).filter(([fileName]) => !redrawnNames.includes(fileName)));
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
  const seenState = readPageState(dependencies, project, node);
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('dri.confluencePages.discardConfirm', { title: node.title }),
    details: [text(node.hasLeft ? 'dri.confluencePages.discardLeftDetails' : 'dri.confluencePages.discardDetails')],
    confirmLabel: text('dri.confluencePages.discard'),
  });
  if (!isConfirmed) return null;
  if (readPageState(dependencies, project, node) !== seenState) throw new UserFacingError('errors.confluence.changedMeanwhile');
  dependencies.confluenceMirror.writePage(project, pageId, dependencies.confluenceMirror.readSyncedPage(project, pageId) ?? '');
  // The window syncs next, which copies them again, or deletes the copy of a page that left.
  for (const { fileName } of listRedrawnImages(dependencies.confluenceMirror, project, node)) {
    dependencies.confluenceMirror.deleteImage(project, { pageId, fileName });
  }
  return readConfluenceTree(dependencies, project);
}

// The text of a page and its images, to tell whether they changed.
function readPageState({ confluenceMirror }: ConfluenceDependencies, project: Project, { id: pageId, imageHashes = {} }: PageNode): string {
  const hashes = Object.keys(imageHashes).map((fileName) => confluenceMirror.hashImage(project, { pageId, fileName }));
  return JSON.stringify([confluenceMirror.readPage(project, pageId), hashes]);
}

export function buildGateway({
  settings,
  createConfluenceGateway,
}: Pick<ConfluenceDependencies, 'settings' | 'createConfluenceGateway'>): ConfluenceGateway {
  const { confluenceSiteUrl, confluenceEmail } = settings.fetch();
  return createConfluenceGateway({
    siteUrl: confluenceSiteUrl,
    email: confluenceEmail,
    apiToken: settings.fetchSecret('confluenceApiToken'),
  });
}
