import type { FigmaLink, FigmaMockups } from '../../../shared/contract/knowledge.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import type { ConfluenceMirror } from '../../confluence/application/ports.ts';
import type { DevaimFileStore, ProjectRepository } from '../../projects/application/ports.ts';
import { type FigmaNode, parseFigmaLinks, selectMockupFrames } from '../domain/figma.ts';

const IMAGE_BATCH_SIZE = 50;
const PROJECT_DOCUMENTS = ['issue.md', 'investigation.md', 'decisions.md', 'dri-status.json'];

export interface FigmaGateway {
  fetchFile(fileKey: string): Promise<{ name: string; document: FigmaNode }>;
  fetchNode(fileKey: string, nodeId: string): Promise<{ name: string; node: FigmaNode | null }>;
  renderImages(fileKey: string, nodeIds: string[]): Promise<Record<string, string | null>>;
}

interface DesignDependencies {
  projects: ProjectRepository;
  devaimFiles: DevaimFileStore;
  confluenceMirror: ConfluenceMirror;
  figma: FigmaGateway;
}

export function listFigmaLinks({ projects, devaimFiles, confluenceMirror }: DesignDependencies, projectId: string): FigmaLink[] {
  const project = projects.fetch(projectId);
  const pageIds = collectPageIds(confluenceMirror.readTree(project)?.root ?? null);
  return parseFigmaLinks(
    ...PROJECT_DOCUMENTS.map((fileName) => devaimFiles.read(project, fileName) ?? ''),
    ...pageIds.map((pageId) => confluenceMirror.readPage(project, pageId) ?? ''),
  );
}

export async function fetchFigmaMockups({ figma }: Pick<DesignDependencies, 'figma'>, link: FigmaLink): Promise<FigmaMockups> {
  const { fileName, roots } = await fetchMockupRoots(figma, link);
  const frames = selectMockupFrames(roots, link.fileKey);
  const imageUrls: Record<string, string | null> = {};
  for (let start = 0; start < frames.length; start += IMAGE_BATCH_SIZE) {
    Object.assign(
      imageUrls,
      await figma.renderImages(
        link.fileKey,
        frames.slice(start, start + IMAGE_BATCH_SIZE).map((frame) => frame.id),
      ),
    );
  }
  return { fileName, frames: frames.map((frame) => ({ ...frame, imageUrl: imageUrls[frame.id] ?? null })) };
}

async function fetchMockupRoots(
  figma: FigmaGateway,
  link: FigmaLink,
): Promise<{ fileName: string; roots: Array<{ node: FigmaNode; pageName: string }> }> {
  if (link.nodeId) {
    const { name, node } = await figma.fetchNode(link.fileKey, link.nodeId);
    if (!node) throw new UserFacingError('This Figma link points to a frame that no longer exists.');
    return { fileName: name, roots: [{ node, pageName: node.name }] };
  }
  const { name, document } = await figma.fetchFile(link.fileKey);
  return { fileName: name, roots: (document.children ?? []).map((page) => ({ node: page, pageName: page.name })) };
}

function collectPageIds(node: { id: string; children: Array<{ id: string; children: unknown[] }> } | null): string[] {
  if (!node) return [];
  return [node.id, ...node.children.flatMap((child) => collectPageIds(child as typeof node))];
}
