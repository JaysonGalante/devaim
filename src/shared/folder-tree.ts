import type { Project, ProjectFolder } from './contract/projects.ts';

export interface FolderTree {
  folders: FolderNode[];
  projects: Project[];
}

export interface FolderNode extends FolderTree {
  folder: ProjectFolder;
  projectCount: number;
}

export interface FolderChoice {
  folder: ProjectFolder;
  depth: number;
}

export function buildFolderTree(folders: readonly ProjectFolder[], projects: readonly Project[]): FolderTree {
  const folderIds = new Set(folders.map((folder) => folder.id));
  const findLevelId = (folderId: string | null) => (folderId !== null && folderIds.has(folderId) ? folderId : null);
  return buildLevel(null);

  function buildLevel(levelId: string | null): FolderTree {
    return {
      folders: folders
        .filter((folder) => findLevelId(folder.parentId) === levelId)
        .sort(compareFolderNames)
        .map(buildFolderNode),
      projects: projects.filter((project) => findLevelId(project.folderId) === levelId),
    };
  }

  function buildFolderNode(folder: ProjectFolder): FolderNode {
    const level = buildLevel(folder.id);
    const projectCount = level.projects.length + level.folders.reduce((count, child) => count + child.projectCount, 0);
    return { folder, ...level, projectCount };
  }
}

export function listFolderChoices(folders: readonly ProjectFolder[]): FolderChoice[] {
  return flattenFolderNodes(buildFolderTree(folders, []).folders, 0);
}

export function collectDescendantIds(folders: readonly ProjectFolder[], folderId: string): string[] {
  return folders
    .filter((folder) => folder.parentId === folderId)
    .flatMap((child) => [child.id, ...collectDescendantIds(folders, child.id)]);
}

export function listFolderPathIds(folders: readonly ProjectFolder[], folderId: string | null): string[] {
  const folder = folders.find((candidate) => candidate.id === folderId);
  return folder ? [folder.id, ...listFolderPathIds(folders, folder.parentId)] : [];
}

function flattenFolderNodes(nodes: FolderNode[], depth: number): FolderChoice[] {
  return nodes.flatMap((node) => [{ folder: node.folder, depth }, ...flattenFolderNodes(node.folders, depth + 1)]);
}

function compareFolderNames(first: ProjectFolder, second: ProjectFolder): number {
  return first.name.localeCompare(second.name, undefined, { numeric: true, sensitivity: 'base' });
}
