import type { ConfluenceTree, PageNode } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { findPageNode } from '#shared/page-tree.ts';

// The folder of the .devaim folder that holds the copy of each page. The links of a page start from it.
export const PAGES_FOLDER = 'confluence/pages';

const PAGE_FILE = new RegExp(`^${PAGES_FOLDER}/(\\d+)\\.md$`);
const COPY_LIFETIME_MS = 10 * 60 * 1000;

// The file of the copy of a page, which the user and the agent edit.
export function buildPageFileName(pageId: string): string {
  return `${PAGES_FOLDER}/${pageId}.md`;
}

export function findPageId(fileName: string): string | null {
  return PAGE_FILE.exec(fileName)?.[1] ?? null;
}

// Whether the pages are to copy again as their screen opens: never copied yet, or a while ago.
export function isCopyOld(tree: ConfluenceTree | null, now: number): boolean {
  return tree === null || now - new Date(tree.syncedAt).getTime() > COPY_LIFETIME_MS;
}

// Whether a page has changes that the user or the agent made here, and that Confluence does not have.
export function hasLocalChanges({ root }: ConfluenceTree): boolean {
  const isChanged = ({ localState, children }: PageNode): boolean => (localState ?? 'synced') !== 'synced' || children.some(isChanged);
  return isChanged(root);
}

// How the copy goes, next to its title.
export interface CopyState {
  readonly text: Text;
  // Whether a screen reader says it by itself. The age of the copy changes with the time: only that of a new copy is news.
  readonly isNews: boolean;
}

// Null until the copy is read.
export function describeCopy({
  tree,
  age,
  isSyncing,
  syncError,
  pushedPageId,
}: {
  // Null before the first copy, undefined until read once.
  tree: ConfluenceTree | null | undefined;
  // How long ago the pages were copied.
  age: Text | null;
  isSyncing: boolean;
  // Why the last sync failed, null once one works.
  syncError: unknown;
  // The page that the user just pushed. It is news until the page changes again.
  pushedPageId: string | null;
}): CopyState | null {
  if (isSyncing) return { text: text('dri.confluencePages.syncing'), isNews: true };
  const pushed = tree && pushedPageId !== null ? findPageNode(tree.root, pushedPageId) : null;
  if (pushed?.localState === 'synced') return { text: text('dri.confluencePages.pushed'), isNews: true };
  if (syncError !== null) return { text: text('dri.confluencePages.syncFailed', { error: describeError(syncError) }), isNews: true };
  if (tree === undefined) return null;
  if (tree === null || age === null) return { text: text('dri.confluencePages.notSyncedYet'), isNews: true };
  return { text: text('dri.confluencePages.synced', { time: age }), isNews: 'key' in age && age.key === 'shared.format.justNow' };
}
