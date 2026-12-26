import type { PageNode, Project } from '#shared/contract';
import type { ConfluenceMirror } from './ports.ts';

// The images of a page whose file is no longer the one that was copied from Confluence.
export function listRedrawnImages(
  confluenceMirror: Pick<ConfluenceMirror, 'hashImage'>,
  project: Project,
  node: PageNode | null,
): Array<{ fileName: string; hash: string }> {
  return Object.entries(node?.imageHashes ?? {}).flatMap(([fileName, copiedHash]) => {
    const hash = node && confluenceMirror.hashImage(project, { pageId: node.id, fileName });
    return hash && hash !== copiedHash ? [{ fileName, hash }] : [];
  });
}
