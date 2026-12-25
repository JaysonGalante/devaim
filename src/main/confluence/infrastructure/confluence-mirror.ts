import fs from 'node:fs';
import path from 'node:path';
import type { DevaimFileStore } from '#main/projects/application/ports.ts';
import type { ConfluenceTree, Project } from '#shared/contract';
import type { ConfluenceMirror, MirrorMediaFile } from '../application/ports.ts';

const MIRROR_DIR = 'confluence';
const PAGE_ID = /^\d+$/;

export function createConfluenceMirror(files: DevaimFileStore): ConfluenceMirror {
  const pagePath = (folder: 'pages' | 'synced', pageId: string) => {
    if (!PAGE_ID.test(pageId)) throw new Error(`Invalid Confluence page id ${pageId}.`);
    return `${MIRROR_DIR}/${folder}/${pageId}.md`;
  };
  const writeTree = (project: Project, tree: ConfluenceTree) =>
    files.write(project, `${MIRROR_DIR}/tree.json`, `${JSON.stringify(tree, null, 2)}\n`);
  const writeChange = (project: Project, relativePath: string, content: string) => {
    if (files.read(project, relativePath) !== content) files.write(project, relativePath, content);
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
    readTree(project) {
      const content = files.read(project, `${MIRROR_DIR}/tree.json`);
      return content === null ? null : (JSON.parse(content) as ConfluenceTree);
    },
    readPage: (project, pageId) => files.read(project, pagePath('pages', pageId)),
    readSyncedPage: (project, pageId) => files.read(project, pagePath('synced', pageId)),
    writePage: (project, pageId, content) => files.write(project, pagePath('pages', pageId), content),
    writeSyncedPage: (project, pageId, content) => files.write(project, pagePath('synced', pageId), content),
    writeTree,

    // Writes only what differs, file by file, in the folder that is there. On Linux, Node stops watching a folder that another
    // one replaces: devaim would no longer hear what the agent writes. What is gone goes first, as some systems take an
    // image renamed from flow.png to Flow.png for the same file. The tree comes last, and a page before its synced version:
    // the next sync completes one that stops half way.
    replaceMirror(project, { tree, index, pages, media = [], preserveMediaPageIds = [] }) {
      const mediaByPath = new Map(media.map((item) => [mediaPath(item), item.content]));
      const pagesByPath = new Map(
        pages.flatMap(({ id, content, syncedContent }) => [
          [pagePath('pages', id), content],
          [pagePath('synced', id), syncedContent],
        ]),
      );
      const isKept = (relativePath: string) =>
        mediaByPath.has(relativePath) ||
        pagesByPath.has(relativePath) ||
        preserveMediaPageIds.some((pageId) => relativePath.startsWith(`${MIRROR_DIR}/media/${pageId}/`));

      for (const folder of ['pages', 'synced', 'media']) {
        for (const relativePath of listFiles(project, `${MIRROR_DIR}/${folder}`)) {
          if (!isKept(relativePath)) files.delete(project, relativePath);
        }
      }
      for (const [relativePath, content] of mediaByPath) {
        if (!isSameFile(files.buildPath(project, relativePath), content)) files.writeBinary(project, relativePath, content);
      }
      for (const [relativePath, content] of pagesByPath) writeChange(project, relativePath, content);
      writeChange(project, `${MIRROR_DIR}/index.md`, index);
      writeTree(project, tree);
    },
  };
}

function mediaPath({ pageId, fileName }: MirrorMediaFile): string {
  if (!PAGE_ID.test(pageId)) throw new Error(`Invalid Confluence page id ${pageId}.`);
  if (!fileName || fileName === '.' || fileName === '..' || fileName !== path.basename(fileName)) {
    throw new Error(`Invalid Confluence media filename ${fileName}.`);
  }
  return `${MIRROR_DIR}/media/${pageId}/${fileName}`;
}

function isSameFile(filePath: string, content: Buffer): boolean {
  return fs.existsSync(filePath) && fs.readFileSync(filePath).equals(content);
}
