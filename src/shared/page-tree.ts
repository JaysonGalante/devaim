import type { PageNode } from './contract/knowledge.ts';

export function findPageNode(node: PageNode, pageId: string): PageNode | null {
  if (node.id === pageId) return node;
  for (const child of node.children) {
    const found = findPageNode(child, pageId);
    if (found) return found;
  }
  return null;
}

export function mapPageTree(node: PageNode, transform: (node: PageNode) => Partial<PageNode>): PageNode {
  return { ...node, ...transform(node), children: node.children.map((child) => mapPageTree(child, transform)) };
}
