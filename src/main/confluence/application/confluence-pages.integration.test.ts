import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it, mock } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { createConfluenceClient } from '#main/integrations/confluence-client.ts';
import { createDevaimFileWatcher } from '#main/projects/infrastructure/devaim-file-watcher.ts';
import { createDevaimFileStore } from '#main/projects/infrastructure/devaim-files.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ConfluenceTree, PageNode } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { findPageNode } from '#shared/page-tree.ts';
import {
  DIAGRAM,
  DIAGRAM_STORAGE,
  buildMirrorPath,
  changeRemotePage,
  findLocalState,
  listMirrorFiles,
  setUpConfluence,
} from '#test-support/confluence.ts';
import { type FakeServices, SAMPLE_PNG } from '#test-support/fake-services.ts';
import { itParam } from '#test-support/it-param.ts';
import { createConfluenceMirror } from '../infrastructure/confluence-mirror.ts';
import { discardConfluenceChanges, pushConfluencePage } from './confluence-pages.ts';
import { syncConfluence } from './sync-confluence.ts';

const EDITED_RIGHTS_PAGE = '# Rights\n\nTeam leads and their deputies.\n';
const FILE_EVENTS_SETTLE_MS = 400;

// Each page of the tree with its state, in the order of the list.
function listStates(tree: ConfluenceTree | null): Array<[string, PageNode['localState']]> {
  const listNode = ({ id, localState, children }: PageNode): Array<[string, PageNode['localState']]> => [
    [id, localState],
    ...children.flatMap(listNode),
  ];
  return tree ? listNode(tree.root) : [];
}

function addRemotePage(services: FakeServices, pageId: string, title: string): void {
  services.confluencePages.set(pageId, { title, version: 1, storage: `<p>${title}</p>`, children: [] });
}

describe('syncConfluence', () => {
  it('copies the page and its subpages as Markdown', async () => {
    const { dependencies, project, confluenceMirror } = await setUpConfluence();

    const tree = await syncConfluence(dependencies, project.id);

    assert.equal(tree?.root.title, 'Spec: weekly reminders');
    assert.deepEqual(
      tree?.root.children.map((child) => [child.title, child.localState]),
      [
        ['Rights', 'synced'],
        ['Rate limit', 'synced'],
      ],
    );
    assert.match(confluenceMirror.readPage(project, '100') ?? '', /## Goal\n\nTeam leads remind late members\./);
  });

  it('keeps the local edits across a new sync', async () => {
    const { dependencies, project, confluenceMirror } = await setUpConfluence();
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);

    const tree = await syncConfluence(dependencies, project.id);

    assert.equal(findLocalState(tree, '101'), 'changed');
    assert.equal(confluenceMirror.readPage(project, '101'), EDITED_RIGHTS_PAGE);
  });

  it('keeps the text of a page that left Confluence, was edited since, and is back', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    await syncConfluence(dependencies, project.id);
    changeRemotePage(services, '100', { children: ['102'] });
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
    changeRemotePage(services, '100', { children: ['101', '102'] });

    const tree = await syncConfluence(dependencies, project.id);

    assert.equal(findLocalState(tree, '101'), 'changed');
    assert.equal(confluenceMirror.readPage(project, '101'), EDITED_RIGHTS_PAGE);
  });

  it('keeps the local edits of a page that changed on Confluence too, in conflict', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
    changeRemotePage(services, '101', { version: 3, storage: '<p>Nobody.</p>' });

    await syncConfluence(dependencies, project.id);
    const tree = await syncConfluence(dependencies, project.id);

    assert.equal(findLocalState(tree, '101'), 'conflict');
    assert.equal(confluenceMirror.readPage(project, '101'), EDITED_RIGHTS_PAGE);
  });

  it('downloads Confluence page image attachments with auth into the mirror and links them in Markdown', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    services.confluencePages.set('100', {
      title: 'Spec: weekly reminders',
      version: 3,
      storage:
        '<h2>Goal</h2>' +
        '<p><ac:image ac:alt="Architecture"><ri:attachment ri:filename="flow diagram.png" /></ac:image></p>' +
        '<table><colgroup><col style="width: 120px" /><col style="width: 240px" /></colgroup>' +
        '<tbody><tr><th><p>Role</p></th><th><p>Action</p></th></tr><tr><td><p>Team lead</p></td><td><p>Send</p><p>Follow up</p></td></tr></tbody></table>',
      children: ['101', '102'],
      attachments: [{ id: 'att-1', title: 'flow diagram.png', mediaType: 'image/png', content: SAMPLE_PNG }],
    });

    await syncConfluence(dependencies, project.id);

    const pageMarkdown = confluenceMirror.readPage(project, '100') ?? '';
    assert.match(pageMarkdown, /!\[Architecture\]\(\.\.\/media\/100\/flow%20diagram\.png\)/);
    assert.match(pageMarkdown, /\| Role \| Action \|\n\| --- \| --- \|\n\| Team lead \| Send<br>Follow up \|/);
    assert.deepEqual(fs.readFileSync(buildMirrorPath(project, 'media/100/flow diagram.png')), SAMPLE_PNG);
  });

  it('keeps what the agent writes in a page while the images download', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    changeRemotePage(services, '102', { storage: DIAGRAM_STORAGE, attachments: [DIAGRAM] });
    await syncConfluence(dependencies, project.id);
    const createConfluenceGateway: typeof createConfluenceClient = (credentials) => {
      const gateway = createConfluenceClient(credentials);
      return {
        ...gateway,
        downloadAttachment: (downloadLink) => {
          confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
          return gateway.downloadAttachment(downloadLink);
        },
      };
    };

    const tree = await syncConfluence({ ...dependencies, createConfluenceGateway }, project.id);

    assert.equal(confluenceMirror.readPage(project, '101'), EDITED_RIGHTS_PAGE);
    assert.equal(findLocalState(tree, '101'), 'changed');
  });

  it('completes a sync that stopped half way, without taking a page for a local change', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    const before = await syncConfluence(dependencies, project.id);
    changeRemotePage(services, '101', { version: 3, storage: '<p>Deputies too.</p>' });
    const files = createDevaimFileStore();
    let writes = 0;
    const stoppingMirror = createConfluenceMirror({
      ...files,
      write: (target, relativePath, content) => {
        if (relativePath.endsWith('/101.md')) writes += 1;
        if (writes === 2) throw new Error('ENOSPC: no space left on device');
        files.write(target, relativePath, content);
      },
    });

    await assert.rejects(() => syncConfluence({ ...dependencies, confluenceMirror: stoppingMirror }, project.id), /ENOSPC/);
    const onceStopped = confluenceMirror.readTree(project)?.syncedAt;
    const tree = await syncConfluence(dependencies, project.id);

    assert.equal(onceStopped, before?.syncedAt);
    assert.deepEqual([findLocalState(tree, '101'), tree && findPageNode(tree.root, '101')?.baseVersion], ['synced', 3]);
  });

  it('keeps the other images when one cannot be downloaded', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    const missing = DIAGRAM_STORAGE.replace('diagram.png', 'missing.png');
    changeRemotePage(services, '101', {
      storage: `${missing}${DIAGRAM_STORAGE}`,
      attachments: [{ ...DIAGRAM, id: 'att-2', title: 'missing.png' }, DIAGRAM],
    });
    const createConfluenceGateway: typeof createConfluenceClient = (credentials) => {
      const gateway = createConfluenceClient(credentials);
      return {
        ...gateway,
        downloadAttachment: (downloadLink) =>
          downloadLink.includes('missing') ? Promise.reject(new Error('No network')) : gateway.downloadAttachment(downloadLink),
      };
    };

    await syncConfluence({ ...dependencies, createConfluenceGateway }, project.id);

    assert.deepEqual(
      listMirrorFiles(project).filter((file) => file.startsWith('media')),
      ['media/101/diagram.png'],
    );
    assert.match(confluenceMirror.readPage(project, '101') ?? '', /\]\(\.\.\/media\/101\/diagram\.png\)/);
  });

  itParam(
    'gives up when Confluence does not answer for ${value.what}, and keeps the copy that is there',
    [
      { what: 'a page', slowMs: 60 * 1000 },
      { what: 'an image', slowMs: 5 * 60 * 1000 },
    ],
    async ({ slowMs }) => {
      const { dependencies, project, services } = await setUpConfluence();
      changeRemotePage(services, '101', { storage: DIAGRAM_STORAGE, attachments: [DIAGRAM] });
      await syncConfluence(dependencies, project.id);
      const before = listMirrorFiles(project);
      const timeout = mock.method(AbortSignal, 'timeout', (delay: number) =>
        delay === slowMs ? AbortSignal.abort(new DOMException('The operation timed out', 'TimeoutError')) : new AbortController().signal,
      );
      after(() => timeout.mock.restore());

      const act = () => syncConfluence(dependencies, project.id);

      await assert.rejects(act, (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.confluence.noAnswer');
      timeout.mock.restore();
      assert.deepEqual(listMirrorFiles(project), before);
    },
  );

  it('deletes what is gone before it writes: some systems take flow.png and Flow.png for one file', async () => {
    const { dependencies, project, services } = await setUpConfluence();
    changeRemotePage(services, '101', { storage: DIAGRAM_STORAGE, attachments: [DIAGRAM] });
    await syncConfluence(dependencies, project.id);
    const renamed = { ...DIAGRAM, title: 'Diagram.png' };
    changeRemotePage(services, '101', {
      version: 3,
      storage: DIAGRAM_STORAGE.replace('diagram.png', 'Diagram.png'),
      attachments: [renamed],
    });
    const files = createDevaimFileStore();
    const steps: string[] = [];
    const confluenceMirror = createConfluenceMirror({
      ...files,
      delete: (target, relativePath) => {
        steps.push(`delete ${relativePath}`);
        files.delete(target, relativePath);
      },
      writeBinary: (target, relativePath, content) => {
        steps.push(`write ${relativePath}`);
        files.writeBinary(target, relativePath, content);
      },
    });

    await syncConfluence({ ...dependencies, confluenceMirror }, project.id);

    assert.deepEqual(steps, ['delete confluence/media/101/diagram.png', 'write confluence/media/101/Diagram.png']);
  });

  it('leaves the pages watched, so devaim hears what the agent writes after any number of syncs', async () => {
    const { dependencies, project, services } = await setUpConfluence();
    fs.mkdirSync(path.join(project.worktreePath, '.devaim'), { recursive: true });
    const heard: Array<{ fileName: string; content: string | null }> = [];
    const watcher = createDevaimFileWatcher(
      createDevaimFileStore(),
      ({ fileName, content }) => heard.push({ fileName, content }),
      () => {},
    );
    watcher.watch(project);
    after(() => watcher.unwatchAll());
    for (const version of [3, 4]) {
      changeRemotePage(services, '101', { version, storage: `<p>Version ${version}</p>` });
      await syncConfluence(dependencies, project.id);
      await setTimeout(FILE_EVENTS_SETTLE_MS);
    }
    heard.length = 0;

    fs.writeFileSync(buildMirrorPath(project, 'pages/101.md'), EDITED_RIGHTS_PAGE);
    fs.writeFileSync(buildMirrorPath(project, 'pages/102.md'), EDITED_RIGHTS_PAGE);
    await setTimeout(FILE_EVENTS_SETTLE_MS);

    assert.deepEqual(
      heard.sort((one, other) => one.fileName.localeCompare(other.fileName)),
      ['101', '102'].map((pageId) => ({ fileName: `confluence/pages/${pageId}.md`, content: EDITED_RIGHTS_PAGE })),
    );
  });

  it('writes only what changed on Confluence', async () => {
    const { dependencies, project, services } = await setUpConfluence();
    for (const pageId of ['101', '102']) changeRemotePage(services, pageId, { storage: DIAGRAM_STORAGE, attachments: [DIAGRAM] });
    await syncConfluence(dependencies, project.id);
    const longAgo = new Date('2026-01-01T00:00:00.000Z');
    for (const file of listMirrorFiles(project)) fs.utimesSync(buildMirrorPath(project, file), longAgo, longAgo);
    changeRemotePage(services, '101', { version: 3, attachments: [{ ...DIAGRAM, content: Buffer.from('another image') }] });
    changeRemotePage(services, '102', { version: 2, storage: `<p>Three a week.</p>${DIAGRAM_STORAGE}` });

    await syncConfluence(dependencies, project.id);

    const written = listMirrorFiles(project).filter((file) => fs.statSync(buildMirrorPath(project, file)).mtimeMs !== longAgo.getTime());
    assert.deepEqual(written, ['media/101/diagram.png', 'pages/102.md', 'synced/102.md', 'tree.json']);
  });

  it('deletes the copy of what left Confluence, and keeps the images of a page with local changes', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    for (const pageId of ['100', '101', '102']) changeRemotePage(services, pageId, { storage: DIAGRAM_STORAGE, attachments: [DIAGRAM] });
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
    changeRemotePage(services, '100', { version: 4, storage: '<p>No image.</p>', children: ['101'], attachments: [] });
    const newDiagram = { ...DIAGRAM, content: Buffer.from('another image') };
    changeRemotePage(services, '101', { version: 3, storage: `<p>Nobody.</p>${DIAGRAM_STORAGE}`, attachments: [newDiagram] });

    await syncConfluence(dependencies, project.id);

    assert.deepEqual(fs.readFileSync(buildMirrorPath(project, 'media/101/diagram.png')), SAMPLE_PNG);

    assert.deepEqual(listMirrorFiles(project), [
      'index.md',
      'media/101/diagram.png',
      ...['pages/100.md', 'pages/101.md', 'synced/100.md', 'synced/101.md'],
      'tree.json',
    ]);
  });
});

describe('syncConfluence, with local changes in a page that left Confluence', () => {
  itParam(
    'keeps the page at the end of the list, marked, after any number of syncs, when ${value.what}',
    [
      {
        what: 'it is moved out of the linked page',
        leave: (services: FakeServices) => changeRemotePage(services, '101', { children: [] }),
        others: [
          ['100', 'synced'],
          ['101', 'synced'],
          ['102', 'synced'],
        ],
      },
      {
        what: 'it is deleted',
        leave: (services: FakeServices) => {
          changeRemotePage(services, '101', { children: [] });
          services.confluencePages.delete('103');
        },
        others: [
          ['100', 'synced'],
          ['101', 'synced'],
          ['102', 'synced'],
        ],
      },
      {
        what: 'its parent page leaves',
        leave: (services: FakeServices) => changeRemotePage(services, '100', { children: ['102'] }),
        others: [
          ['100', 'synced'],
          ['102', 'synced'],
        ],
      },
    ],
    async ({ leave, others }) => {
      const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
      addRemotePage(services, '103', 'Deputies');
      changeRemotePage(services, '101', { children: ['103'] });
      await syncConfluence(dependencies, project.id);
      const syncedContent = confluenceMirror.readSyncedPage(project, '103');
      confluenceMirror.writePage(project, '103', EDITED_RIGHTS_PAGE);
      leave(services);

      await syncConfluence(dependencies, project.id);
      const tree = await syncConfluence(dependencies, project.id);

      assert.deepEqual(listStates(tree), [...others, ['103', 'left']]);
      assert.match(fs.readFileSync(buildMirrorPath(project, 'index.md'), 'utf8'), /\[Deputies\]\(pages\/103\.md\) \(no longer under/);
      assert.deepEqual(
        [confluenceMirror.readPage(project, '103'), confluenceMirror.readSyncedPage(project, '103')],
        [EDITED_RIGHTS_PAGE, syncedContent],
      );
    },
  );

  it('lists a page and its subpage once each when both have local changes and leave together', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    addRemotePage(services, '103', 'Deputies');
    changeRemotePage(services, '101', { children: ['103'] });
    await syncConfluence(dependencies, project.id);
    for (const pageId of ['101', '103']) confluenceMirror.writePage(project, pageId, EDITED_RIGHTS_PAGE);
    changeRemotePage(services, '100', { children: ['102'] });

    const tree = await syncConfluence(dependencies, project.id);

    assert.deepEqual(listStates(tree), [
      ['100', 'synced'],
      ['102', 'synced'],
      ['101', 'left'],
      ['103', 'left'],
    ]);
  });

  it('keeps the page that a new one pushes over the limit of 300 pages', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    const pageIds = Array.from({ length: 299 }, (_, index) => String(1000 + index));
    for (const pageId of [...pageIds, '2000']) addRemotePage(services, pageId, `Page ${pageId}`);
    changeRemotePage(services, '100', { children: pageIds });
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '1298', EDITED_RIGHTS_PAGE);
    changeRemotePage(services, '100', { children: ['2000', ...pageIds] });

    const tree = await syncConfluence(dependencies, project.id);

    assert.equal(findLocalState(tree, '1298'), 'left');
    assert.equal(confluenceMirror.readPage(project, '1298'), EDITED_RIGHTS_PAGE);
  });

  itParam(
    'lists the page again, as ${value.title}, when the editor or the agent writes in it after it left',
    [
      { title: 'Rights', edited: '# Rights\n\nSource: https://acme.atlassian.net/wiki/spaces/P/pages/101\n\nDeputies too.\n' },
      { title: 'Rights of all', edited: 'Draft.\n\n# Rights of all\n\nDeputies too.\n' },
      { title: '101', edited: 'Deputies too.\n' },
    ],
    async ({ title, edited }) => {
      const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
      await syncConfluence(dependencies, project.id);
      changeRemotePage(services, '100', { children: ['102'] });
      const onceLeft = await syncConfluence(dependencies, project.id);
      confluenceMirror.writePage(project, '101', edited);
      fs.mkdirSync(buildMirrorPath(project, 'pages/drafts'));
      for (const file of ['pages/notes.md', 'pages/drafts/104.md'])
        fs.writeFileSync(buildMirrorPath(project, file), 'Not the copy of a page.');

      const onceWritten = await syncConfluence(dependencies, project.id);
      const tree = await syncConfluence(dependencies, project.id);

      assert.equal(findLocalState(onceLeft, '101'), undefined);
      for (const synced of [onceWritten, tree])
        assert.deepEqual(listStates(synced), [
          ['100', 'synced'],
          ['102', 'synced'],
          ['101', 'left'],
        ]);
      assert.deepEqual([tree && findPageNode(tree.root, '101')?.title, confluenceMirror.readPage(project, '101')], [title, edited]);
    },
  );

  it('takes for a conflict a text written after its page left, once the page is back', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence([true]);
    changeRemotePage(services, '101', { version: 1 });
    await syncConfluence(dependencies, project.id);
    const remoteText = confluenceMirror.readPage(project, '101');
    changeRemotePage(services, '100', { children: ['102'] });
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
    await syncConfluence(dependencies, project.id);
    changeRemotePage(services, '100', { children: ['101', '102'] });

    const onceBack = await syncConfluence(dependencies, project.id);
    const backText = confluenceMirror.readPage(project, '101');
    await discardConfluenceChanges(dependencies, project.id, '101');
    const onceDiscarded = await syncConfluence(dependencies, project.id);

    assert.deepEqual([findLocalState(onceBack, '101'), backText], ['conflict', EDITED_RIGHTS_PAGE]);
    assert.deepEqual([findLocalState(onceDiscarded, '101'), confluenceMirror.readPage(project, '101')], ['synced', remoteText]);
  });

  itParam(
    'gives the page its place back once it is again on Confluence, as ${value.state}',
    [
      { state: 'changed', version: 2, versionBefore: 2 },
      { state: 'conflict', version: 3, versionBefore: 2 },
      { state: 'conflict', version: 3, versionBefore: 3 },
    ],
    async ({ state, version, versionBefore }) => {
      const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
      await syncConfluence(dependencies, project.id);
      confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
      changeRemotePage(services, '101', { version: versionBefore });
      await syncConfluence(dependencies, project.id);
      changeRemotePage(services, '100', { children: ['102'] });
      await syncConfluence(dependencies, project.id);
      changeRemotePage(services, '100', { children: ['101', '102'] });
      changeRemotePage(services, '101', { version });

      const tree = await syncConfluence(dependencies, project.id);

      assert.deepEqual(listStates(tree), [
        ['100', 'synced'],
        ['101', state],
        ['102', 'synced'],
      ]);
      const page = tree && findPageNode(tree.root, '101');
      assert.deepEqual([page?.baseVersion, page?.lossyElementCount], [2, 1]);
      assert.equal(confluenceMirror.readPage(project, '101'), EDITED_RIGHTS_PAGE);
    },
  );
});

describe('pushConfluencePage', () => {
  it('pushes an edited page as the next version, after the user confirms', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence([true]);
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);

    const tree = await pushConfluencePage(dependencies, project.id, '101');

    assert.equal(services.confluencePages.get('101')?.version, 3);
    assert.match(services.confluencePages.get('101')?.storage ?? '', /Team leads and their deputies\./);
    assert.equal(findLocalState(tree, '101'), 'synced');
  });

  it('changes nothing on Confluence when the user cancels', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence([false]);
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);

    const tree = await pushConfluencePage(dependencies, project.id, '101');

    assert.equal(tree, null);
    assert.equal(services.confluencePages.get('101')?.version, 2);
  });

  it('refuses to push another text than the one that the user saw behind the question', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence();
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
    const confirmation: Confirmation = {
      confirm: () => {
        confluenceMirror.writePage(project, '101', '# Rights\n\nFrom the agent.\n');
        return Promise.resolve(true);
      },
    };

    const act = () => pushConfluencePage({ ...dependencies, confirmation }, project.id, '101');

    await assert.rejects(
      act,
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.confluence.changedMeanwhile',
    );
    assert.equal(services.confluencePages.get('101')?.version, 2);
  });

  it('refuses to overwrite a page changed on Confluence since the last sync', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence([true]);
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
    const remotePage = services.confluencePages.get('101');
    if (remotePage) services.confluencePages.set('101', { ...remotePage, version: 3 });

    const act = () => pushConfluencePage(dependencies, project.id, '101');

    await assert.rejects(act, (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.confluence.newerVersion');
  });

  it('refuses to push a page that left the linked page, without asking', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence([true]);
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
    changeRemotePage(services, '100', { children: ['102'] });
    await syncConfluence(dependencies, project.id);
    const isPageLeft = (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.confluence.pageLeft';
    const act = () => pushConfluencePage(dependencies, project.id, '101');

    await assert.rejects(act, isPageLeft);
    const onceMoved = services.confluencePages.get('101')?.version;
    services.confluencePages.delete('101');
    await assert.rejects(act, isPageLeft);

    assert.deepEqual([onceMoved, dependencies.confirmation.requests], [2, []]);
  });
});

describe('discardConfluenceChanges', () => {
  it('drops no other text than the one that the user saw behind the question', async () => {
    const { dependencies, project, confluenceMirror } = await setUpConfluence();
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', '# Rights\n\nMine.\n');
    const confirmation: Confirmation = {
      confirm: () => {
        confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
        return Promise.resolve(true);
      },
    };

    const act = () => discardConfluenceChanges({ ...dependencies, confirmation }, project.id, '101');

    await assert.rejects(
      act,
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.confluence.changedMeanwhile',
    );
    assert.equal(confluenceMirror.readPage(project, '101'), EDITED_RIGHTS_PAGE);
  });

  it('puts back the last synced version', async () => {
    const { dependencies, project, confluenceMirror } = await setUpConfluence([true]);
    await syncConfluence(dependencies, project.id);
    const syncedPage = confluenceMirror.readPage(project, '101');
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);

    const tree = await discardConfluenceChanges(dependencies, project.id, '101');

    assert.deepEqual(
      dependencies.confirmation.requests.map(({ details }) => details),
      [[text('dri.confluencePages.discardDetails')]],
    );
    assert.equal(confluenceMirror.readPage(project, '101'), syncedPage);
    assert.equal(findLocalState(tree, '101'), 'synced');
  });

  it('says that a page that left goes away, and the next sync deletes its copy', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpConfluence([true]);
    changeRemotePage(services, '101', { storage: DIAGRAM_STORAGE, attachments: [DIAGRAM] });
    await syncConfluence(dependencies, project.id);
    confluenceMirror.writePage(project, '101', EDITED_RIGHTS_PAGE);
    changeRemotePage(services, '100', { children: ['102'] });
    await syncConfluence(dependencies, project.id);

    await discardConfluenceChanges(dependencies, project.id, '101');
    const tree = await syncConfluence(dependencies, project.id);

    assert.deepEqual(
      dependencies.confirmation.requests.map(({ details }) => details),
      [[text('dri.confluencePages.discardLeftDetails')]],
    );
    assert.equal(findLocalState(tree, '101'), undefined);
    assert.deepEqual(
      listMirrorFiles(project).filter((file) => file.includes('101')),
      [],
    );
  });
});
