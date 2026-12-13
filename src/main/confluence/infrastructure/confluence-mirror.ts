import fs from 'node:fs';
import path from 'node:path';
import type { ConfluenceTree } from '../../../shared/contract/knowledge.ts';
import type { DevaimFileStore } from '../../projects/application/ports.ts';
import type { ConfluenceMirror } from '../application/ports.ts';

const MIRROR_DIR = 'confluence';
const PAGE_ID = /^\d+$/;

export function createConfluenceMirror(files: DevaimFileStore): ConfluenceMirror {
  const pagePath = (folder: 'pages' | 'synced', pageId: string) => {
    if (!PAGE_ID.test(pageId)) throw new Error(`Invalid Confluence page id ${pageId}.`);
    return `${MIRROR_DIR}/${folder}/${pageId}.md`;
  };
  const writeTree = (project: Parameters<ConfluenceMirror['writeTree']>[0], tree: ConfluenceTree) =>
    files.write(project, `${MIRROR_DIR}/tree.json`, `${JSON.stringify(tree, null, 2)}\n`);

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

    replaceMirror(project, { tree, index, pages }) {
      const mirrorPath = files.buildPath(project, MIRROR_DIR);
      const stagingPath = `${mirrorPath}.staging`;
      fs.rmSync(stagingPath, { recursive: true, force: true });
      for (const folder of ['pages', 'synced']) fs.mkdirSync(path.join(stagingPath, folder), { recursive: true });
      for (const page of pages) {
        fs.writeFileSync(path.join(stagingPath, 'pages', `${page.id}.md`), page.content);
        fs.writeFileSync(path.join(stagingPath, 'synced', `${page.id}.md`), page.syncedContent);
      }
      fs.writeFileSync(path.join(stagingPath, 'index.md'), index);
      fs.writeFileSync(path.join(stagingPath, 'tree.json'), `${JSON.stringify(tree, null, 2)}\n`);
      fs.rmSync(mirrorPath, { recursive: true, force: true });
      fs.renameSync(stagingPath, mirrorPath);
    },
  };
}
