import type { PageNode } from '../../../src/shared/contract/knowledge.ts';
import { generateNumber } from './sequence.ts';

export function generatePageNode(overrides: Partial<PageNode> = {}): PageNode {
  const id = overrides.id ?? String(generateNumber());
  const version = overrides.version ?? 1;
  return {
    id,
    title: `Page ${id}`,
    url: `https://acme.atlassian.net/wiki/spaces/P/pages/${id}`,
    version,
    baseVersion: version,
    lossyElementCount: 0,
    children: [],
    ...overrides,
  };
}
