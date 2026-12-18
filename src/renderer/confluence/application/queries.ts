import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { type ProjectGateway, findDevaimFile, markDevaimFilesStale, projectsQuery } from '#renderer/projects/index.ts';
import { markStale, runChange, watchData, watchEachData, write } from '#renderer/shared/cache/index.ts';
import type { ConfluenceTree, Project } from '#shared/contract';
import type { ConfluenceGateway } from './ports.ts';

export interface ConfluenceData {
  queryClient: QueryClient;
  confluence: ConfluenceGateway;
}

// What connectConfluence() watches: the copy of the pages lives in the .devaim folder of the worktree of the project.
export interface ConfluenceSources {
  queryClient: QueryClient;
  projects: ProjectGateway;
}

const TREE_KEY = ['confluence', 'tree'] as const;
const PAGE_KEY = ['confluence', 'page'] as const;
// The file of the .devaim folder that holds the copy of a page, which the user and the agent edit.
const PAGE_FILE = /^confluence\/pages\/(\d+)\.md$/;

function buildTreeKey(projectId: string) {
  return [...TREE_KEY, projectId] as const;
}

function buildPageKey(projectId: string, pageId: string) {
  return [...PAGE_KEY, projectId, pageId] as const;
}

// Each is read again each time it is asked for: the agent edits the copy of the pages outside devaim.

// The pages copied from Confluence, and whether each copy was changed since: null before the first sync.
export function confluenceTreeQuery(confluence: ConfluenceGateway, projectId: string) {
  return queryOptions({ queryKey: buildTreeKey(projectId), queryFn: () => confluence.readConfluenceTree(projectId) });
}

// The copy of a page, null when it was not copied.
export function confluencePageQuery(confluence: ConfluenceGateway, projectId: string, pageId: string) {
  return queryOptions({
    queryKey: buildPageKey(projectId, pageId),
    queryFn: () => confluence.readConfluencePage(projectId, pageId),
  });
}

// The project of a key of confluenceTreeQuery(), or null for any other key: the data of other contexts that the main
// process reads from the copied pages watches it.
export function findConfluenceTree(queryKey: QueryKey): { projectId: string } | null {
  const [context, kind, projectId] = queryKey;
  const isTree = queryKey.length === 3 && context === TREE_KEY[0] && kind === TREE_KEY[1];
  return isTree && typeof projectId === 'string' ? { projectId } : null;
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.

export async function readConfluenceTree({ queryClient, confluence }: ConfluenceData, projectId: string): Promise<ConfluenceTree | null> {
  return write(queryClient, confluenceTreeQuery(confluence, projectId).queryKey, await confluence.readConfluenceTree(projectId));
}

export async function readConfluencePage(
  { queryClient, confluence }: ConfluenceData,
  projectId: string,
  pageId: string,
): Promise<string | null> {
  return write(
    queryClient,
    confluencePageQuery(confluence, projectId, pageId).queryKey,
    await confluence.readConfluencePage(projectId, pageId),
  );
}

// Marks stale the tree and the pages of a project when its worktree moves, and the tree and a page when the file of its
// copy changes, whether a change, an event or a read brought them, until the returned function is called.
export function connectConfluence({ queryClient, projects }: ConfluenceSources): () => void {
  const stops = [
    watchData(queryClient, projectsQuery(projects).queryKey, findProjectsDependents),
    watchEachData(queryClient, findPageFile, ({ projectId, pageId }) => [buildTreeKey(projectId), buildPageKey(projectId, pageId)]),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

// Each change writes the tree the main process returns. A sync copies every page again, and discarding the changes of a
// page copies it back: they mark the copies stale, here and among the files of the project. Pushing a page sends its
// copy unchanged. A push or a discard the user does not confirm answers null and leaves the cache as it was.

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
async function markPagesStale(queryClient: QueryClient, projectId: string, pageId?: string): Promise<void> {
  await Promise.all([
    markStale(queryClient, [pageId ? buildPageKey(projectId, pageId) : [...PAGE_KEY, projectId]]),
    markDevaimFilesStale(queryClient, projectId, (fileName) => {
      const filePageId = PAGE_FILE.exec(fileName)?.[1];
      return filePageId !== undefined && (pageId === undefined || filePageId === pageId);
    }),
  ]);
}

// The copy of a page among the files of the .devaim folder: the watcher keeps no other file.
function findPageFile(queryKey: QueryKey): { projectId: string; pageId: string } | null {
  const file = findDevaimFile(queryKey);
  const pageId = file && PAGE_FILE.exec(file.fileName)?.[1];
  return file && pageId ? { projectId: file.projectId, pageId } : null;
}

function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  return next.flatMap((project) => {
    const before = previous.find((candidate) => candidate.id === project.id);
    return before && before.worktreePath !== project.worktreePath ? [buildTreeKey(project.id), [...PAGE_KEY, project.id]] : [];
  });
}
