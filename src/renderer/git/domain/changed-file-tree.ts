import type { ChangedFile } from '#shared/contract';
import { type ChangedFileRow, listFileRows } from './changes.ts';

export type FileLayout = 'tree' | 'flat';

export interface FileEntry extends ChangedFileRow {
  readonly kind: 'file';
  readonly name: string;
  readonly commentCount: number;
}

export interface FolderEntry {
  readonly kind: 'folder';
  readonly key: string;
  readonly name: string;
  readonly path: string;
  readonly children: readonly TreeEntry[];
  readonly fileCount: number;
  readonly commentCount: number;
}

export type TreeEntry = FolderEntry | FileEntry;

export interface TreeRow {
  readonly entry: TreeEntry;
  readonly parent: FolderEntry | undefined;
  readonly level: number;
  readonly position: number;
  readonly size: number;
  readonly isExpanded: boolean | undefined;
}

interface Directory {
  readonly folders: Map<string, Directory>;
  readonly files: FileEntry[];
}

function directory(): Directory {
  return { folders: new Map(), files: [] };
}

// Keep the incoming order for Flat. Tree uses the same file entries under their own folders.
export function listFileEntries(files: readonly ChangedFile[], commentCounts: ReadonlyMap<ChangedFile, number>): FileEntry[] {
  return listFileRows(files).map((row) => ({
    ...row,
    kind: 'file',
    name: row.file.path.slice(row.file.path.lastIndexOf('/') + 1),
    commentCount: commentCounts.get(row.file) ?? 0,
  }));
}

export function buildFileTree(files: readonly FileEntry[]): TreeEntry[] {
  const root = directory();
  for (const entry of files) {
    let parent = root;
    for (const name of entry.file.path.split('/').slice(0, -1)) {
      let child = parent.folders.get(name);
      if (!child) {
        child = directory();
        parent.folders.set(name, child);
      }
      parent = child;
    }
    parent.files.push(entry);
  }
  return listChildren(root, '');
}

export function listTreeRows(entries: readonly TreeEntry[], isFolded: (folder: FolderEntry) => boolean): TreeRow[] {
  const rows: TreeRow[] = [];
  function visit(siblings: readonly TreeEntry[], parent: FolderEntry | undefined, level: number): void {
    siblings.forEach((entry, index) => {
      const isExpanded = entry.kind === 'folder' ? !isFolded(entry) : undefined;
      rows.push({ entry, parent, level, position: index + 1, size: siblings.length, isExpanded });
      if (entry.kind === 'folder' && isExpanded) visit(entry.children, entry, level + 1);
    });
  }
  visit(entries, undefined, 1);
  return rows;
}

export function listFolders(entries: readonly TreeEntry[]): FolderEntry[] {
  return entries.flatMap((entry) => (entry.kind === 'folder' ? [entry, ...listFolders(entry.children)] : []));
}

export function matchFileEntries(files: readonly FileEntry[], query: string): readonly FileEntry[] {
  const wanted = query.trim().toLowerCase();
  return wanted ? files.filter(({ file }) => file.path.toLowerCase().includes(wanted)) : files;
}

// Keep the names, keys and totals of real folders when only some of their files match.
export function filterFileTree(entries: readonly TreeEntry[], matches: ReadonlySet<FileEntry>): TreeEntry[] {
  return entries.flatMap((entry): TreeEntry[] => {
    if (entry.kind === 'file') return matches.has(entry) ? [entry] : [];
    const children = filterFileTree(entry.children, matches);
    return children.length > 0 ? [{ ...entry, children }] : [];
  });
}

export function listViewedEntries(entries: readonly TreeEntry[], isViewed: (file: FileEntry) => boolean): ReadonlySet<string> {
  const viewed = new Set<string>();
  function visit(entry: TreeEntry): boolean {
    const marked = entry.kind === 'file' ? isViewed(entry) : entry.children.map(visit).every(Boolean);
    if (marked) viewed.add(entry.key);
    return marked;
  }
  entries.forEach(visit);
  return viewed;
}

export function countViewedFiles(
  groups: readonly { readonly key: string; readonly files: readonly FileEntry[] }[],
  viewed: ReadonlyMap<string, ReadonlySet<string>>,
): { marked: number; total: number } {
  let total = 0;
  let marked = 0;
  for (const { key, files } of groups) {
    total += files.length;
    const entries = viewed.get(key);
    for (const file of files) {
      if (entries?.has(file.key)) marked += 1;
    }
  }
  return { marked, total };
}

function listChildren({ folders, files }: Directory, prefix: string): TreeEntry[] {
  return [
    ...[...folders].sort(([first], [second]) => first.localeCompare(second)).map(([name, child]) => compressFolder(child, name, prefix)),
    ...[...files].sort((first, second) => first.name.localeCompare(second.name)),
  ];
}

function compressFolder(directory: Directory, name: string, prefix: string): FolderEntry {
  // Use the start of the chain as its key, so a change to its tail can keep the fold and keyboard focus.
  const key = `\0folder:${prefix}${name}`;
  let end = directory;
  let label = name;
  for (let only = findOnlyFolder(end); only; only = findOnlyFolder(end)) {
    const [nextName, next] = only;
    label += `/${nextName}`;
    end = next;
  }
  const path = `${prefix}${label}`;
  const children = listChildren(end, `${path}/`);
  return {
    kind: 'folder',
    key,
    name: label,
    path,
    children,
    fileCount: children.reduce((count, child) => count + (child.kind === 'folder' ? child.fileCount : 1), 0),
    commentCount: children.reduce((count, child) => count + child.commentCount, 0),
  };
}

function findOnlyFolder({ files, folders }: Directory): [string, Directory] | undefined {
  return files.length === 0 && folders.size === 1 ? folders.entries().next().value : undefined;
}
