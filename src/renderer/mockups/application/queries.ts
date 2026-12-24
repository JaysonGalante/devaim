import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { findConfluenceTree } from '#renderer/confluence/index.ts';
import { type ProjectGateway, findDevaimFile, projectsQuery } from '#renderer/projects/index.ts';
import { type SettingsGateway, accountsQuery, settingsQuery } from '#renderer/settings/index.ts';
import { forget, isSame, watchData, watchEachData } from '#renderer/shared/cache/index.ts';
import type { ConfluenceTree, FigmaLink, PageNode, Project } from '#shared/contract';
import type { MockupGateway } from './ports.ts';

// What connectMockups() watches: the Figma links come from files of the project and from the copy of its Confluence
// pages, and the mockups from Figma, with the token of the settings.
export interface MockupSources {
  queryClient: QueryClient;
  settings: SettingsGateway;
  projects: ProjectGateway;
}

const MOCKUPS_KEY = ['mockups', 'figma-mockups'] as const;
// The files of the .devaim folder the main process finds the Figma links in, with the copy of each Confluence page.
const LINKED_FILES = ['issue.md', 'investigation.md', 'decisions.md', 'dri-status.json'];
const CONFLUENCE_PAGE_FILE = /^confluence\/pages\/\d+\.md$/;

function buildLinksKey(projectId: string) {
  return ['mockups', 'figma-links', projectId] as const;
}

export function figmaLinksQuery(mockups: MockupGateway, projectId: string) {
  return queryOptions({ queryKey: buildLinksKey(projectId), queryFn: () => mockups.listFigmaLinks(projectId) });
}

// The frames of the file or of the frame a link points to: two links to the same frame share them.
export function figmaMockupsQuery(mockups: MockupGateway, link: FigmaLink) {
  return queryOptions({ queryKey: [...MOCKUPS_KEY, link.fileKey, link.nodeId] as const, queryFn: () => mockups.fetchFigmaMockups(link) });
}

// Marks stale the links of a project when a file they come from changes, when its copy of Confluence is synced again or
// its pages change, or when its worktree moves. Forgets every mockup when the Figma token or account changes. Whether a
// change, an event or a read brought it, until the returned function is called. A sync copies every page again in one
// move, which the main process does not announce page by page: the links follow the time of the sync.
export function connectMockups({ queryClient, settings, projects }: MockupSources): () => void {
  const stops = [
    watchData(queryClient, projectsQuery(projects).queryKey, findProjectsDependents),
    watchEachData(queryClient, findLinkedFile, ({ projectId }) => [buildLinksKey(projectId)]),
    watchEachData(
      queryClient,
      findConfluenceTree,
      ({ projectId }, previous: ConfluenceTree | null | undefined, next: ConfluenceTree | null) =>
        previous !== undefined && isSame(listCopies(previous), listCopies(next)) ? [] : [buildLinksKey(projectId)],
    ),
    // A token replaced by another stays saved: only the accounts, once read again, tell that it reaches another account.
    // An account that could not be checked may still be the same one.
    watchData(
      queryClient,
      settingsQuery(settings).queryKey,
      (previous, next) => (previous.savedSecrets.figmaToken === next.savedSecrets.figmaToken ? [] : [MOCKUPS_KEY]),
      forget,
    ),
    watchData(
      queryClient,
      accountsQuery(settings).queryKey,
      (previous, next) => (next.figma.error !== undefined || isSame(previous.figma, next.figma) ? [] : [MOCKUPS_KEY]),
      forget,
    ),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  return next.flatMap((project) => {
    const before = previous.find((candidate) => candidate.id === project.id);
    return before && before.worktreePath !== project.worktreePath ? [buildLinksKey(project.id)] : [];
  });
}

// A file the links come from, among the files of the .devaim folder: the watcher keeps no other file.
function findLinkedFile(queryKey: QueryKey): { projectId: string } | null {
  const file = findDevaimFile(queryKey);
  return file && (LINKED_FILES.includes(file.fileName) || CONFLUENCE_PAGE_FILE.test(file.fileName)) ? file : null;
}

// The time of the sync and the pages, in the order the main process reads them for links: the first link found wins.
function listCopies(tree: ConfluenceTree | null): [string | null, string[]] {
  const listIds = (node: PageNode): string[] => [node.id, ...node.children.flatMap(listIds)];
  return tree ? [tree.syncedAt, listIds(tree.root)] : [null, []];
}
