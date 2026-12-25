import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation, ConfirmationRequest } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ConfluenceTree, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { findPageNode, mapPageTree } from '#shared/page-tree.ts';
import { convertMarkdownToStorage, parseMirrorPage } from '../domain/confluence-storage.ts';
import { computeLocalState } from '../domain/page-tree.ts';
import type { ConfluenceCredentials, ConfluenceGateway, ConfluenceMirror } from './ports.ts';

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

export function buildGateway({ settings, createConfluenceGateway }: ConfluenceDependencies): ConfluenceGateway {
  const { confluenceSiteUrl, confluenceEmail } = settings.fetch();
  return createConfluenceGateway({
    siteUrl: confluenceSiteUrl,
    email: confluenceEmail,
    apiToken: settings.fetchSecret('confluenceApiToken'),
  });
}
