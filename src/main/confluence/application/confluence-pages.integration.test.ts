import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createConfluenceClient } from '#main/integrations/confluence-client.ts';
import { createDevaimFileStore } from '#main/projects/infrastructure/devaim-files.ts';
import type { ConfluenceTree, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { findPageNode } from '#shared/page-tree.ts';
import { SAMPLE_PNG, VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import { createScriptedConfirmation, createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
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
    const mediaPath = path.join(project.worktreePath, '.devaim', 'confluence', 'media', '100', 'flow diagram.png');
    assert.deepEqual(fs.readFileSync(mediaPath), SAMPLE_PNG);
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
