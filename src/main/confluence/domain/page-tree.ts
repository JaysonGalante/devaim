import type { PageLocalState, PageNode } from '#shared/contract';
import { mapPageTree } from '#shared/page-tree.ts';

export function computeLocalState(
  node: PageNode,
  { localContent, syncedContent, hasRedrawnImage }: { localContent: string | null; syncedContent: string | null; hasRedrawnImage: boolean },
): PageLocalState {
  if (node.hasLeft) return 'left';
  const isTextChanged = localContent !== null && syncedContent !== null && localContent !== syncedContent;
  if (!isTextChanged && !hasRedrawnImage) return 'synced';
  return node.version === node.baseVersion ? 'changed' : 'conflict';
}

// What the tree keeps of the copy of each page: what the local changes of the page started from.
export type PageBase = Pick<PageNode, 'baseVersion' | 'lossyElementCount' | 'imageHashes'>;

export function setPageBases(root: PageNode, bases: ReadonlyMap<string, PageBase>): PageNode {
  return mapPageTree(root, (node) => ({ ...bases.get(node.id), localState: undefined }));
}

// The agent reads the index: without this note, it would take the page for a current one.
const LEFT_NOTE = ' (no longer under the linked Confluence page: kept for its local changes)';

export function buildIndexMarkdown(root: PageNode): string {
  return `# Confluence pages\n\n${buildIndexLines(root, 0).join('\n')}\n`;
}

function buildIndexLines(node: PageNode, depth: number): string[] {
  return [
    `${'  '.repeat(depth)}- [${node.title}](pages/${node.id}.md)${node.hasLeft ? LEFT_NOTE : ''}`,
    ...node.children.flatMap((child) => buildIndexLines(child, depth + 1)),
  ];
}
