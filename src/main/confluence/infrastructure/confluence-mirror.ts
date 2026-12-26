import fs from 'node:fs';
import path from 'node:path';
import type { DevaimFileStore } from '#main/projects/application/ports.ts';
import { readFileInside } from '#main/shared/infrastructure/read-file-inside.ts';
import type { ConfluenceTree, Project } from '#shared/contract';
import { findPageNode } from '#shared/page-tree.ts';
import type { ConfluenceMirror, MirrorPage } from '../application/ports.ts';
import { assertPageId } from '../domain/confluence-page-id.ts';
import {
  CONFLUENCE_FOLDER as MIRROR_DIR,
  type PageImage,
  buildPageImagePath,
  hashImageContent,
  parsePageImagePath,
} from '../domain/page-image.ts';

const PAGE_PATH = new RegExp(`^${MIRROR_DIR}/pages/(\\d+)\\.md$`);

export function createConfluenceMirror(files: DevaimFileStore): ConfluenceMirror {
  const pagePath = (folder: 'pages' | 'synced', pageId: string) => {
    assertPageId(pageId);
    return `${MIRROR_DIR}/${folder}/${pageId}.md`;
  };
  const readTree = (project: Project): ConfluenceTree | null => {
    const content = files.read(project, `${MIRROR_DIR}/tree.json`);
    return content === null ? null : (JSON.parse(content) as ConfluenceTree);
  };
  const writeTree = (project: Project, tree: ConfluenceTree) =>
    files.write(project, `${MIRROR_DIR}/tree.json`, `${JSON.stringify(tree, null, 2)}\n`);
  const writeChange = (project: Project, relativePath: string, content: string) => {
    if (files.read(project, relativePath) !== content) files.write(project, relativePath, content);
  };
  const readImage = (project: Project, image: PageImage) => readFileInside(files.buildPath(project, ''), buildPageImagePath(image));
  // The list of the pages compares every image each time it is read: an image is read again only once its file changed.
  const knownHashes = new Map<string, { version: string; hash: string }>();
  const hashImage = (project: Project, image: PageImage): string | null => {
    const filePath = files.buildPath(project, buildPageImagePath(image));
    const stats = fs.statSync(filePath, { throwIfNoEntry: false });
    const version = `${stats?.mtimeMs} ${stats?.size}`;
    const known = knownHashes.get(filePath);
    if (known?.version === version) return known.hash;
    const content = stats ? readImage(project, image) : null;
    if (content === null) return null;
    const hash = hashImageContent(content);
    knownHashes.set(filePath, { version, hash });
    return hash;
  };
  // Every file of a folder of the .devaim folder and of its subfolders, by its path from there.
  const listFiles = (project: Project, folder: string): string[] => {
    const folderPath = files.buildPath(project, folder);
    if (!fs.existsSync(folderPath)) return [];
    return fs
      .readdirSync(folderPath, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => path.relative(folderPath, path.join(entry.parentPath, entry.name)))
      .map((filePath) => `${folder}/${filePath.split(path.sep).join('/')}`);
  };

  return {
    readTree,
    listPageIds: (project) =>
      listFiles(project, `${MIRROR_DIR}/pages`)
        .flatMap((relativePath) => PAGE_PATH.exec(relativePath)?.[1] ?? [])
        .sort(),
    readPage: (project, pageId) => files.read(project, pagePath('pages', pageId)),
    readSyncedPage: (project, pageId) => files.read(project, pagePath('synced', pageId)),
    writePage: (project, pageId, content) => files.write(project, pagePath('pages', pageId), content),
    writeSyncedPage: (project, pageId, content) => files.write(project, pagePath('synced', pageId), content),
    writeTree,
    readImage,
    hashImage,
    deleteImage: (project, image) => files.delete(project, buildPageImagePath(image)),

    // Writes only what differs, file by file, in the folder that is there. On Linux, Node stops watching a folder that another
    // one replaces: devaim would no longer hear what the agent writes. What is gone goes first, as some systems take an
    // image renamed from flow.png to Flow.png for the same file. The tree comes last, and a page before its synced version:
    // the next sync completes one that stops half way.
    replaceMirror(project, { tree, index, pages }) {
      const imagesByPath = new Map(pages.flatMap(({ images = [] }) => images.map((image) => [buildPageImagePath(image), image.content])));
      const pagesByPath = new Map(
        pages.flatMap(({ id, content, syncedContent }) => [
          [pagePath('pages', id), content],
          [pagePath('synced', id), syncedContent],
        ]),
      );
      const isLocalImage = createLocalImageFilter(pages, readTree(project));
      const isKept = (relativePath: string) =>
        imagesByPath.has(relativePath) || pagesByPath.has(relativePath) || isLocalImage(relativePath);

      for (const folder of ['pages', 'synced', 'media']) {
        for (const relativePath of listFiles(project, `${MIRROR_DIR}/${folder}`)) {
          if (!isKept(relativePath)) files.delete(project, relativePath);
        }
      }
      for (const [relativePath, content] of imagesByPath) {
        if (!isSameFile(files.buildPath(project, relativePath), content)) files.writeBinary(project, relativePath, content);
      }
      for (const [relativePath, content] of pagesByPath) writeChange(project, relativePath, content);
      writeChange(project, `${MIRROR_DIR}/index.md`, index);
      writeTree(project, tree);
    },
  };
}

// Tells the images that a sync keeps though Confluence does not have them: all those of a page with local changes, and those
// added since the last sync. The text that shows one of them can still wait to be saved.
function createLocalImageFilter(pages: MirrorPage[], previousTree: ConfluenceTree | null): (relativePath: string) => boolean {
  return (relativePath) => {
    const image = parsePageImagePath(relativePath);
    const page = pages.find(({ id }) => id === image?.pageId);
    if (!image || !page) return false;
    const copiedImages = previousTree && findPageNode(previousTree.root, image.pageId)?.imageHashes;
    return !page.images || (copiedImages ? !Object.hasOwn(copiedImages, image.fileName) : false);
  };
}

function isSameFile(filePath: string, content: Buffer): boolean {
  return fs.existsSync(filePath) && fs.readFileSync(filePath).equals(content);
}
