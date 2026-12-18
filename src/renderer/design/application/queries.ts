import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { findConfluenceTree } from '#renderer/confluence/index.ts';
import { type ProjectGateway, findDevaimFile, projectsQuery } from '#renderer/projects/index.ts';
import { type SettingsGateway, accountsQuery, settingsQuery } from '#renderer/settings/index.ts';
import { isSame, watchData, watchEachData, write } from '#renderer/shared/cache/index.ts';
import type { ConfluenceTree, FigmaLink, FigmaMockups, PageNode, Project } from '#shared/contract';
import type { DesignGateway } from './ports.ts';

export interface DesignData {
  queryClient: QueryClient;
  design: DesignGateway;
}

// What connectDesign() watches: the Figma links come from files of the project and from the copy of its Confluence
// pages, and the mockups from Figma, with the token of the settings.
export interface DesignSources {
  queryClient: QueryClient;
  settings: SettingsGateway;
  projects: ProjectGateway;
}

const MOCKUPS_KEY = ['design', 'figma-mockups'] as const;
// The files of the .devaim folder the main process finds the Figma links in, with the copy of each Confluence page.
const LINKED_FILES = ['issue.md', 'investigation.md', 'decisions.md', 'dri-status.json'];
const CONFLUENCE_PAGE_FILE = /^confluence\/pages\/\d+\.md$/;

function buildLinksKey(projectId: string) {
  return ['design', 'figma-links', projectId] as const;
}

// Each is read again each time it is asked for: the agent writes the links in the files of the project, and the
// designers change the mockups in Figma.

export function figmaLinksQuery(design: DesignGateway, projectId: string) {
  return queryOptions({ queryKey: buildLinksKey(projectId), queryFn: () => design.listFigmaLinks(projectId) });
}

// The frames of the file or of the frame a link points to: two links to the same frame share them.
export function figmaMockupsQuery(design: DesignGateway, link: FigmaLink) {
  return queryOptions({ queryKey: [...MOCKUPS_KEY, link.fileKey, link.nodeId] as const, queryFn: () => design.fetchFigmaMockups(link) });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.

export async function readFigmaLinks({ queryClient, design }: DesignData, projectId: string): Promise<FigmaLink[]> {
  return write(queryClient, figmaLinksQuery(design, projectId).queryKey, await design.listFigmaLinks(projectId));
}

export async function readFigmaMockups({ queryClient, design }: DesignData, link: FigmaLink): Promise<FigmaMockups> {
  return write(queryClient, figmaMockupsQuery(design, link).queryKey, await design.fetchFigmaMockups(link));
}

// Marks stale the links of a project when a file they come from changes, when its copy of Confluence is synced again or
// its pages change, or when its worktree moves; and every mockup when the Figma token or account changes. Whether a
// change, an event or a read brought it, until the returned function is called. A sync copies every page again in one
// move, which the main process does not announce page by page: the links follow the time of the sync.
export function connectDesign({ queryClient, settings, projects }: DesignSources): () => void {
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
    watchData(queryClient, settingsQuery(settings).queryKey, (previous, next) =>
      previous.savedSecrets.figmaToken === next.savedSecrets.figmaToken ? [] : [MOCKUPS_KEY],
    ),
    watchData(queryClient, accountsQuery(settings).queryKey, (previous, next) => (isSame(previous.figma, next.figma) ? [] : [MOCKUPS_KEY])),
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
