import type { PageLocalState, PageNode } from '../../../shared/contract/knowledge.ts';
import { mapPageTree } from '../../../shared/page-tree.ts';

export function computeLocalState(
  node: PageNode,
  { localContent, syncedContent }: { localContent: string | null; syncedContent: string | null },
): PageLocalState {
  const isChanged = localContent !== null && syncedContent !== null && localContent !== syncedContent;
  if (!isChanged) return 'synced';
  return node.version === node.baseVersion ? 'changed' : 'conflict';
}

export function setBaseVersions(root: PageNode, baseVersions: Map<string, number>): PageNode {
  return mapPageTree(root, (node) => ({ baseVersion: baseVersions.get(node.id) ?? node.version, localState: undefined }));
}

export function buildIndexMarkdown(root: PageNode): string {
  return `# Confluence pages\n\n${buildIndexLines(root, 0).join('\n')}\n`;
}

function buildIndexLines(node: PageNode, depth: number): string[] {
  return [
    `${'  '.repeat(depth)}- [${node.title}](pages/${node.id}.md)`,
    ...node.children.flatMap((child) => buildIndexLines(child, depth + 1)),
  ];
}
