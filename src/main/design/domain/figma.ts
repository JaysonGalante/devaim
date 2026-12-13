import type { FigmaFrame, FigmaLink } from '../../../shared/contract/knowledge.ts';

const FIGMA_URL = /https:\/\/(?:www\.)?figma\.com\/(?:design|file|proto)\/([A-Za-z0-9]+)[^\s)\]>"'`]*/g;
const NODE_ID = /[?&]node-id=(\d+)(?:-|:|%3A)(\d+)/i;
const FRAME_TYPES = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET']);
const CONTAINER_TYPES = new Set(['CANVAS', 'SECTION']);

export interface FigmaNode {
  id: string;
  name: string;
  type: string;
  absoluteBoundingBox?: { width: number; height: number } | null;
  children?: FigmaNode[];
}

export function parseFigmaLinks(...texts: string[]): FigmaLink[] {
  const links = new Map<string, FigmaLink>();
  for (const [url, fileKey] of texts.flatMap((content) => [...content.matchAll(FIGMA_URL)])) {
    if (!fileKey) continue;
    const nodeMatch = url.match(NODE_ID);
    const nodeId = nodeMatch ? `${nodeMatch[1]}:${nodeMatch[2]}` : null;
    const key = `${fileKey}/${nodeId ?? ''}`;
    if (!links.has(key)) links.set(key, { fileKey, nodeId, url });
  }
  return [...links.values()];
}

export function selectMockupFrames(
  roots: Array<{ node: FigmaNode; pageName: string }>,
  fileKey: string,
): Array<Omit<FigmaFrame, 'imageUrl'>> {
  return roots.flatMap(({ node, pageName }) => collectFrames(node).map((frame) => buildFrame(frame, pageName, fileKey)));
}

export function buildFigmaFrameUrl(fileKey: string, nodeId: string): string {
  return `https://www.figma.com/design/${fileKey}/?node-id=${nodeId.replace(':', '-')}`;
}

function collectFrames(node: FigmaNode): FigmaNode[] {
  if (FRAME_TYPES.has(node.type)) return [node];
  if (!CONTAINER_TYPES.has(node.type)) return [];
  return (node.children ?? []).flatMap((child) =>
    FRAME_TYPES.has(child.type) ? [child] : child.type === 'SECTION' ? collectFrames(child) : [],
  );
}

function buildFrame(node: FigmaNode, pageName: string, fileKey: string): Omit<FigmaFrame, 'imageUrl'> {
  return {
    id: node.id,
    name: node.name,
    pageName,
    width: node.absoluteBoundingBox?.width ?? 0,
    height: node.absoluteBoundingBox?.height ?? 0,
    url: buildFigmaFrameUrl(fileKey, node.id),
  };
}
