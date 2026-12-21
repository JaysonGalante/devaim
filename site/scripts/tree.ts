// The folder trees of the docs, such as the one of docs/architecture.md, with a link on each folder and file that
// exists in the repository. A tree is a `text` block whose lines start with a folder or a file name.
// The indent says which folder holds a line. Other lines, such as the rest of a description, stay text.

export type PathKind = 'file' | 'directory';

export interface TreeLine {
  text: string;
  // Where the name is in the line, and the file or folder it names in the repository.
  link?: { start: number; end: number; repositoryPath: string; kind: PathKind };
}

const ENTRY = /^( *)(\S+)/;
const FILE_NAME = /^[\w.<>@-]+\.[a-z]{1,5}$/i;

// The lines of the block, with their links. Undefined when no line names a file or a folder that exists: the block
// is not a tree.
export function linkTree(code: string, findKind: (repositoryPath: string) => PathKind | undefined): TreeLine[] | undefined {
  const folders: { indent: number; name: string }[] = [];
  let linkCount = 0;
  const lines = code
    .replace(/\n$/, '')
    .split('\n')
    .map((text): TreeLine => {
      const match = ENTRY.exec(text);
      const indent = match?.[1]?.length ?? 0;
      const name = match?.[2] ?? '';
      const isFolder = name.endsWith('/');
      if (!isFolder && !FILE_NAME.test(name)) return { text };
      while (folders.length > 0 && (folders.at(-1)?.indent ?? 0) >= indent) folders.pop();
      const repositoryPath = [...folders.map((folder) => folder.name), name].join('').replace(/\/$/, '');
      if (isFolder) folders.push({ indent, name });
      const kind = findKind(repositoryPath);
      if (kind === undefined || kind !== (isFolder ? 'directory' : 'file')) return { text };
      linkCount += 1;
      return { text, link: { start: indent, end: indent + name.length, repositoryPath, kind } };
    });
  return linkCount === 0 ? undefined : lines;
}
