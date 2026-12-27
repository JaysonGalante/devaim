import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { type ProjectGateway, findDevaimFile, markDevaimFilesStale, projectsQuery } from '#renderer/projects/index.ts';
import { markStale, runChange, watchData, watchEachData, write } from '#renderer/shared/cache/index.ts';
import type { ConfluenceTree, Project } from '#shared/contract';
import { findPageId, hasLocalChanges } from '../domain/page-copies.ts';
import type { ConfluenceGateway } from './ports.ts';

export interface ConfluenceData {
  queryClient: QueryClient;
  confluence: ConfluenceGateway;
}

// What connectConfluence() watches: the copy of the pages lives in the .devaim folder of the worktree of the project.
export interface ConfluenceSources {
  queryClient: QueryClient;
  projects: ProjectGateway;
  confluence: Pick<ConfluenceGateway, 'onConfluenceImagesChanged'>;
}

const TREE_KEY = ['confluence', 'tree'] as const;

function buildTreeKey(projectId: string) {
  return [...TREE_KEY, projectId] as const;
}

// The pages copied from Confluence, and whether each copy was changed since: null before the first sync. It is read again
// each time it is asked for, as the agent edits the copies outside devaim. The copy of a page is a file of the .devaim
// folder, which devaimFileQuery() reads.
export function confluenceTreeQuery(confluence: ConfluenceGateway, projectId: string) {
  return queryOptions({ queryKey: buildTreeKey(projectId), queryFn: () => confluence.readConfluenceTree(projectId) });
}

// Whether the pages were copied, and changed here since. For a screen that shows every project, and that reads it from time to time:
// each change of a page marks the tree stale, and a sync can change hundreds. Null before the first sync.
export function copiedPagesQuery(confluence: ConfluenceGateway, projectId: string) {
  return queryOptions({
    queryKey: ['confluence', 'copied-pages', projectId] as const,
    queryFn: async () => {
      const tree = await confluence.readConfluenceTree(projectId);
      return tree && { haveLocalChanges: hasLocalChanges(tree) };
    },
  });
}

// The project of a key of confluenceTreeQuery(), or null for any other key: the data of other contexts that the main
// process reads from the copied pages watches it.
export function findConfluenceTree(queryKey: QueryKey): { projectId: string } | null {
  const [context, kind, projectId] = queryKey;
  const isTree = queryKey.length === 3 && context === TREE_KEY[0] && kind === TREE_KEY[1];
  return isTree && typeof projectId === 'string' ? { projectId } : null;
}

// Marks stale the tree of a project when its worktree moves, and when the file of a page changes, until the returned function
// is called. It does so whether a change, an event or a read brought them. When the images change, it marks the pages stale
// too: a page loads its images again once it is read.
export function connectConfluence({ queryClient, projects, confluence }: ConfluenceSources): () => void {
  const stops = [
    watchData(queryClient, projectsQuery(projects).queryKey, findProjectsDependents),
    watchEachData(queryClient, findPageFile, ({ projectId }) => [buildTreeKey(projectId)]),
    confluence.onConfluenceImagesChanged(({ projectId }) => {
      void markStale(queryClient, [buildTreeKey(projectId)]);
      void markPagesStale(queryClient, projectId);
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

// Each change writes the tree the main process returns. A sync copies every page again, and discarding the changes of a
// page copies it back: they mark the files of the copies stale. Pushing a page sends its copy unchanged. A push or a
// discard the user does not confirm answers null and leaves the cache as it was.

export async function syncConfluence(data: ConfluenceData, projectId: string): Promise<ConfluenceTree | null> {
  const markPages = () => markPagesStale(data.queryClient, projectId);
  const tree = await runChange(
    () => data.confluence.syncConfluence(projectId),
    () => Promise.all([markStale(data.queryClient, [buildTreeKey(projectId)]), markPages()]),
  );
  write(data.queryClient, confluenceTreeQuery(data.confluence, projectId).queryKey, tree);
  await markPages();
  return tree;
}

export async function pushConfluencePage(
  { queryClient, confluence }: ConfluenceData,
  projectId: string,
  pageId: string,
): Promise<ConfluenceTree | null> {
  const tree = await runChange(
    () => confluence.pushConfluencePage(projectId, pageId),
    () => markStale(queryClient, [buildTreeKey(projectId)]),
  );
  if (tree) write(queryClient, confluenceTreeQuery(confluence, projectId).queryKey, tree);
  return tree;
}

export async function discardConfluenceChanges(data: ConfluenceData, projectId: string, pageId: string): Promise<ConfluenceTree | null> {
  const markPage = () => markPagesStale(data.queryClient, projectId, pageId);
  const tree = await runChange(
    () => data.confluence.discardConfluenceChanges(projectId, pageId),
    () => Promise.all([markStale(data.queryClient, [buildTreeKey(projectId)]), markPage()]),
  );
  if (!tree) return tree;
  write(data.queryClient, confluenceTreeQuery(data.confluence, projectId).queryKey, tree);
  await markPage();
  return tree;
}

// The copy of one page, or of every page, of the project.
function markPagesStale(queryClient: QueryClient, projectId: string, pageId?: string): Promise<void> {
  return markDevaimFilesStale(queryClient, projectId, (fileName) => {
    const filePageId = findPageId(fileName);
    return filePageId !== null && (pageId === undefined || filePageId === pageId);
  });
}

// The project of the copy of a page among the files of the .devaim folder: the watcher keeps no other file.
function findPageFile(queryKey: QueryKey): { projectId: string } | null {
  const file = findDevaimFile(queryKey);
  return file && findPageId(file.fileName) !== null ? { projectId: file.projectId } : null;
}

function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  return next.flatMap((project) => {
    const before = previous.find((candidate) => candidate.id === project.id);
    return before && before.worktreePath !== project.worktreePath ? [buildTreeKey(project.id)] : [];
  });
}
