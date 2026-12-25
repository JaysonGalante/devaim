import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it, mock } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { createConfluenceClient } from '#main/integrations/confluence-client.ts';
import { createDevaimFileWatcher } from '#main/projects/infrastructure/devaim-file-watcher.ts';
import { createDevaimFileStore } from '#main/projects/infrastructure/devaim-files.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ConfluenceTree, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { findPageNode } from '#shared/page-tree.ts';
import { type FakeConfluencePage, type FakeServices, SAMPLE_PNG, VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import { createScriptedConfirmation, createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createConfluenceMirror } from '../infrastructure/confluence-mirror.ts';
import { discardConfluenceChanges, pushConfluencePage, syncConfluence } from './confluence-pages.ts';

async function setUpConfluence(confirmationAnswers: boolean[] = []) {
  const root = createTemporaryDirectory();
  const services = await startFakeServices();
  after(() => services.close());
  const projects = createTestCollection<Project>(root, 'project');
  const project = generateProject({ type: 'dri', confluencePageId: '100', worktreePath: path.join(root, 'worktree') });
  projects.insert(project);
  const confluenceMirror = createConfluenceMirror(createDevaimFileStore());
  return {
    project,
    services,
    confluenceMirror,
    dependencies: {
      settings: createTestSettings(root, {
        confluenceSiteUrl: services.confluenceUrl,
        confluenceEmail: 'demo@example.com',
        secrets: { confluenceApiToken: VALID_TOKEN },
      }),
      projects,
      confluenceMirror,
      createConfluenceGateway: createConfluenceClient,
      confirmation: createScriptedConfirmation(confirmationAnswers),
    },
  };
}

const EDITED_RIGHTS_PAGE = '# Rights\n\nTeam leads and their deputies.\n';
const FILE_EVENTS_SETTLE_MS = 400;
const DIAGRAM = { id: 'att-1', title: 'diagram.png', mediaType: 'image/png', content: SAMPLE_PNG };
const DIAGRAM_STORAGE = '<p><ac:image ac:alt="Diagram"><ri:attachment ri:filename="diagram.png" /></ac:image></p>';

function changeRemotePage(services: FakeServices, pageId: string, changes: Partial<FakeConfluencePage>): void {
  const page = services.confluencePages.get(pageId);
  assert.ok(page);
  services.confluencePages.set(pageId, { ...page, ...changes });
}

function buildMirrorPath(project: Project, relativePath: string): string {
  return path.join(project.worktreePath, '.devaim', 'confluence', relativePath);
}

function listMirrorFiles(project: Project): string[] {
  const folder = buildMirrorPath(project, '');
  return fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .sort();
}

function findLocalState(tree: ConfluenceTree | null, pageId: string) {
  return tree ? findPageNode(tree.root, pageId)?.localState : undefined;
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
    const watcher = createDevaimFileWatcher(createDevaimFileStore(), ({ fileName, content }) => heard.push({ fileName, content }));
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

    assert.equal(confluenceMirror.readPage(project, '101'), syncedPage);
    assert.equal(findLocalState(tree, '101'), 'synced');
  });
});
