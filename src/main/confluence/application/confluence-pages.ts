import type { ConfluenceTree, PageNode } from '../../../shared/contract/knowledge.ts';
import type { Project } from '../../../shared/contract/projects.ts';
import { UserFacingError, text } from '../../../shared/errors.ts';
import { findPageNode, mapPageTree } from '../../../shared/page-tree.ts';
import type { ProjectRepository } from '../../projects/application/ports.ts';
import type { SettingsStore } from '../../settings/application/ports.ts';
import type { Confirmation } from '../../shared/infrastructure/confirmation-dialog.ts';
import { buildConfluenceMarkdownConverter } from '../domain/confluence-markdown.ts';
import { buildMirrorPage, convertMarkdownToStorage, parseMirrorPage } from '../domain/confluence-storage.ts';
import { buildIndexMarkdown, computeLocalState, setBaseVersions } from '../domain/page-tree.ts';
import type { ConfluenceCredentials, ConfluenceGateway, ConfluenceMirror, ConfluencePage, MirrorPage } from './ports.ts';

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
  if (!project.confluencePageId) throw new UserFacingError('Link a Confluence page to this project first.');
  const pages: ConfluencePage[] = [];
  const remoteRoot = await fetchPageTree(buildGateway(dependencies), project.confluencePageId, { depth: 0, pages });
  const previousTree = readConfluenceTree(dependencies, project);
  const convertToMarkdown = buildConfluenceMarkdownConverter();
  const baseVersions = new Map<string, number>();
  const mirrorPages: MirrorPage[] = pages.map((page) => {
    const remoteContent = buildMirrorPage({ title: page.title, url: page.url, markdown: convertToMarkdown(page.storageBody) });
    const previousNode = previousTree ? findPageNode(previousTree.root, page.id) : null;
    if (previousNode && previousNode.localState !== 'synced') {
      baseVersions.set(page.id, previousNode.baseVersion);
      return {
        id: page.id,
        content: dependencies.confluenceMirror.readPage(project, page.id) ?? remoteContent,
        syncedContent: dependencies.confluenceMirror.readSyncedPage(project, page.id) ?? remoteContent,
      };
    }
    baseVersions.set(page.id, page.version);
    return { id: page.id, content: remoteContent, syncedContent: remoteContent };
  });
  const root = setBaseVersions(remoteRoot, baseVersions);
  dependencies.confluenceMirror.replaceMirror(project, {
    tree: { syncedAt: new Date().toISOString(), root },
    index: buildIndexMarkdown(root),
    pages: mirrorPages,
  });
  return readConfluenceTree(dependencies, project);
}

export async function pushConfluencePage(
  dependencies: ConfluenceDependencies,
  projectId: string,
  pageId: string,
): Promise<ConfluenceTree | null> {
  const project = dependencies.projects.fetch(projectId);
  const tree = readConfluenceTree(dependencies, project);
  const node = tree && findPageNode(tree.root, pageId);
  if (!node || node.localState === 'synced') throw new UserFacingError('This page has no local change to push.');

  const gateway = buildGateway(dependencies);
  const remotePage = await gateway.fetchPage(pageId);
  if (remotePage.version !== node.baseVersion) {
    throw new UserFacingError('Confluence has a newer version of this page. Discard your local changes, sync, then apply them again.');
  }
  const localContent = dependencies.confluenceMirror.readPage(project, pageId) ?? '';
  const { title, markdown } = parseMirrorPage(localContent);
  const pageTitle = title ?? node.title;
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Push "{title}" to Confluence?', { title: pageTitle }),
    details: [
      text('Your local version replaces the page on Confluence (version {version}). Everyone with access to the page sees it.', {
        version: remotePage.version,
      }),
      ...(remotePage.lossyElementCount > 0
        ? [
            text(
              'The page has {count} Confluence elements that devaim cannot copy, such as macros, Jira links or images: the push removes them.',
              { count: remotePage.lossyElementCount },
            ),
          ]
        : []),
    ],
    confirmLabel: text('Push to Confluence'),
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
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Discard the local changes of "{title}"?', { title: node.title }),
    details: [text('The page goes back to its last synced version. Your changes and the agent changes are lost.')],
    confirmLabel: text('Discard changes'),
  });
  if (!isConfirmed) return null;
  dependencies.confluenceMirror.writePage(project, pageId, dependencies.confluenceMirror.readSyncedPage(project, pageId) ?? '');
  return readConfluenceTree(dependencies, project);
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
