import type { FigmaGateway } from '#main/design/application/figma-mockups.ts';
import type { FigmaNode } from '#main/design/domain/figma.ts';
import { UserFacingError } from '#shared/errors.ts';

export const FIGMA_API_URL = 'https://api.figma.com/v1';
const FILE_DEPTH = '3';
const NODE_DEPTH = '2';

export function createFigmaClient(getToken: () => string | null, apiUrl = FIGMA_API_URL) {
  async function fetchJson<Result>(path: string, params: Record<string, string> = {}): Promise<Result> {
    const token = getToken();
    if (!token) throw new UserFacingError('Add your Figma personal access token in Settings to see the mockups.');
    const response = await fetch(`${apiUrl}${path}?${new URLSearchParams(params)}`, { headers: { 'X-Figma-Token': token } });
    if (!response.ok)
      throw new UserFacingError('Figma answered {status}: {message}', {
        status: response.status,
        message: (await response.text()).slice(0, 200),
      });
    return (await response.json()) as Result;
  }

  const gateway: FigmaGateway = {
    fetchFile: (fileKey) => fetchJson<{ name: string; document: FigmaNode }>(`/files/${fileKey}`, { depth: FILE_DEPTH }),

    async fetchNode(fileKey, nodeId) {
      const result = await fetchJson<{ name: string; nodes: Record<string, { document: FigmaNode } | null> }>(`/files/${fileKey}/nodes`, {
        ids: nodeId,
        depth: NODE_DEPTH,
      });
      return { name: result.name, node: result.nodes[nodeId]?.document ?? null };
    },

    async renderImages(fileKey, nodeIds) {
      const result = await fetchJson<{ images: Record<string, string | null> }>(`/images/${fileKey}`, {
        ids: nodeIds.join(','),
        format: 'png',
        scale: '1',
      });
      return result.images;
    },
  };

  return {
    ...gateway,
    async fetchUserName(): Promise<string> {
      const user = await fetchJson<{ handle: string; email: string }>('/me');
      return `${user.handle} (${user.email})`;
    },
  };
}
