import type { PageNode } from './contract/knowledge.ts';

export function findPageNode(node: PageNode, pageId: string): PageNode | null {
  return findFirstPage(node, ({ id }) => id === pageId);
}

// The first page for which matches() holds: a page comes before its subpages.
export function findFirstPage(node: PageNode, matches: (page: PageNode) => boolean): PageNode | null {
  if (matches(node)) return node;
  for (const child of node.children) {
    const found = findFirstPage(child, matches);
    if (found) return found;
  }
  return null;
}

export function mapPageTree(node: PageNode, transform: (node: PageNode) => Partial<PageNode>): PageNode {
  return { ...node, ...transform(node), children: node.children.map((child) => mapPageTree(child, transform)) };
}
