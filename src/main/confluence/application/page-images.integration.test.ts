import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, mock } from 'node:test';
import { createConfluenceClient } from '#main/integrations/confluence-client.ts';
import { createDevaimFileStore } from '#main/projects/infrastructure/devaim-files.ts';
import type { Confirmation, ConfirmationRequest } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type MessageKey, text } from '#shared/i18n/text.ts';
import { findPageNode, mapPageTree } from '#shared/page-tree.ts';
import {
  DIAGRAM,
  DIAGRAM_STORAGE,
  buildMirrorPath,
  changeRemotePage,
  findLocalState,
  listMirrorFiles,
  setUpConfluence,
} from '#test-support/confluence.ts';
import { type FakeConfluencePage, SAMPLE_PNG } from '#test-support/fake-services.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createConfluenceMirror } from '../infrastructure/confluence-mirror.ts';
import { discardConfluenceChanges, pushConfluencePage, readConfluenceTree } from './confluence-pages.ts';
import { createPageImage } from './create-page-image.ts';
import type { ConfluenceGateway, ConfluenceMirror } from './ports.ts';
import { syncConfluence } from './sync-confluence.ts';

const NEW_PNG = Buffer.concat([SAMPLE_PNG, Buffer.from('new')]);
const OTHER_PNG = Buffer.concat([SAMPLE_PNG, Buffer.from('other')]);

// The pages are copied, and Rights shows diagram.png.
async function setUpCopiedPages(confirmationAnswers?: boolean[]) {
  const setUp = await setUpConfluence(confirmationAnswers);
  const { dependencies, project, services, confluenceMirror } = setUp;
  changeRemotePage(services, '101', { storage: DIAGRAM_STORAGE, attachments: [{ ...DIAGRAM }] });
  await syncConfluence(dependencies, project.id);
  return {
    ...setUp,
    writeImage: (relativePath: string, content: Buffer) => {
      const filePath = buildMirrorPath(project, relativePath);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content);
    },
    // Adds words to Rights, or images.
    editRights: (added: string) => confluenceMirror.writePage(project, '101', `${confluenceMirror.readPage(project, '101')}\n${added}\n`),
    readRights: () => services.confluencePages.get('101'),
    listAttachments: () => services.confluencePages.get('101')?.attachments?.map(({ title, content }) => [title, content.toString()]),
    findRightsState: () => findLocalState(readConfluenceTree(dependencies, project), '101'),
  };
}

// The gateway of the fake Confluence, with some of its calls replaced.
function replaceCalls(replace: (gateway: ConfluenceGateway) => Partial<ConfluenceGateway>): typeof createConfluenceClient {
  return (credentials) => {
    const gateway = createConfluenceClient(credentials);
    return { ...gateway, ...replace(gateway) };
  };
}

// As a version of devaim that kept no hash copied the pages.
function forgetHashes(confluenceMirror: ConfluenceMirror, project: Project): void {
  const tree = confluenceMirror.readTree(project);
  assert.ok(tree);
  confluenceMirror.writeTree(project, { ...tree, root: mapPageTree(tree.root, () => ({ imageHashes: undefined })) });
}

function isFailure(key: MessageKey, params?: Record<string, unknown>) {
  return (error: unknown) => {
    assert.ok(error instanceof UserFacingError, String(error));
    assert.equal(error.text.key, key);
    if (params) assert.deepEqual(error.text.params, params);
    return true;
  };
}

const listDetailKeys = (requests: ConfirmationRequest[]) =>
  requests.map(({ details = [] }) => details.map((detail) => ('key' in detail ? [detail.key, detail.params] : detail)).slice(1));

describe('pushConfluencePage, with images', () => {
  it('sends the images added to the page, tells how many first, and shows them on Confluence', async () => {
    const { dependencies, project, writeImage, editRights, readRights, listAttachments, findRightsState } = await setUpCopiedPages();
    writeImage('media/101/flow (1).png', NEW_PNG);
    writeImage('media/101/unused.png', OTHER_PNG);
    editRights('![The flow](../media/101/flow%20%281%29.png "In two steps")');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(listDetailKeys(dependencies.confirmation.requests), [[['dri.confluencePages.pushSendsImages', { count: 1 }]]]);
    assert.deepEqual(listAttachments(), [
      ['diagram.png', SAMPLE_PNG.toString()],
      ['flow (1).png', NEW_PNG.toString()],
    ]);
    assert.equal(readRights()?.attachments?.[1]?.mediaType, 'image/png');
    assert.match(
      readRights()?.storage ?? '',
      /<ac:image ac:alt="The flow"><ri:attachment ri:filename="flow \(1\)\.png" \/><ac:caption>In two steps<\/ac:caption><\/ac:image>$/,
    );
    assert.equal(findRightsState(), 'synced');
  });

  it('sends each image once, and says nothing of those that Confluence has', async () => {
    const { dependencies, project, writeImage, editRights, listAttachments } = await setUpCopiedPages();
    writeImage('media/101/flow.png', NEW_PNG);
    editRights('![](../media/101/flow.png)');
    await pushConfluencePage(dependencies, project.id, '101');
    editRights('More.');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(listDetailKeys(dependencies.confirmation.requests)[1], []);
    assert.equal(listAttachments()?.length, 2);
  });

  it('goes on after a push that sent the images and not the page', async () => {
    const { dependencies, project, writeImage, editRights, readRights, listAttachments } = await setUpCopiedPages();
    writeImage('media/101/flow.png', NEW_PNG);
    writeImage('media/101/diagram.png', OTHER_PNG);
    editRights('![](../media/101/flow.png)');
    const createConfluenceGateway = replaceCalls(() => ({ updatePage: () => Promise.reject(new Error('No network')) }));
    await assert.rejects(() => pushConfluencePage({ ...dependencies, createConfluenceGateway }, project.id, '101'), /No network/);

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(listDetailKeys(dependencies.confirmation.requests), [[['dri.confluencePages.pushSendsImages', { count: 2 }]], []]);
    assert.deepEqual(listAttachments(), [
      ['diagram.png', OTHER_PNG.toString()],
      ['flow.png', NEW_PNG.toString()],
    ]);
    assert.equal(readRights()?.version, 3);
  });

  it('goes on after such a push when the agent draws the image once more', async () => {
    const { dependencies, project, writeImage, listAttachments } = await setUpCopiedPages();
    writeImage('media/101/diagram.png', NEW_PNG);
    const createConfluenceGateway = replaceCalls(() => ({ updatePage: () => Promise.reject(new Error('No network')) }));
    await assert.rejects(() => pushConfluencePage({ ...dependencies, createConfluenceGateway }, project.id, '101'), /No network/);
    writeImage('media/101/diagram.png', OTHER_PNG);

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(listAttachments(), [['diagram.png', OTHER_PNG.toString()]]);
  });

  it('counts and sends once an image that the page links in two ways', async () => {
    const { dependencies, project, writeImage, editRights, listAttachments } = await setUpCopiedPages();
    writeImage('media/101/flow (1).png', NEW_PNG);
    editRights('![](<../media/101/flow (1).png>) ![](../media/101/flow%20%281%29.png)');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(listDetailKeys(dependencies.confirmation.requests), [[['dri.confluencePages.pushSendsImages', { count: 1 }]]]);
    assert.equal(listAttachments()?.length, 2);
  });

  it('is done with a page whose image was drawn again, then taken out of the text', async () => {
    const { dependencies, project, confluenceMirror, writeImage, listAttachments, findRightsState } = await setUpCopiedPages();
    writeImage('media/101/diagram.png', NEW_PNG);
    confluenceMirror.writePage(project, '101', '# Rights\n\nNo image.\n');

    await pushConfluencePage(dependencies, project.id, '101');
    const oncePushed = findRightsState();
    const tree = await syncConfluence(dependencies, project.id);

    assert.deepEqual(
      { oncePushed, onceSynced: findLocalState(tree, '101'), attachments: listAttachments() },
      { oncePushed: 'synced', onceSynced: 'synced', attachments: [['diagram.png', SAMPLE_PNG.toString()]] },
    );
  });

  it('keeps the name of an attachment that its copy cannot have, and finds it once its copy is gone', async () => {
    const { dependencies, project, services, writeImage, editRights, readRights } = await setUpCopiedPages();
    const image = '<ac:image><ri:attachment ri:filename=".a/b.jpg" /></ac:image>';
    changeRemotePage(services, '101', { storage: image, attachments: [{ ...DIAGRAM, title: '.a/b.jpg' }] });
    await syncConfluence(dependencies, project.id);
    writeImage('media/101/a-b.jpg', NEW_PNG);
    await pushConfluencePage(dependencies, project.id, '101');
    const attachments = readRights()?.attachments;
    fs.rmSync(buildMirrorPath(project, 'media/101/a-b.jpg'));
    editRights('More.');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(attachments, [{ ...DIAGRAM, title: '.a/b.jpg', mediaType: 'image/jpeg', content: NEW_PNG }]);
    assert.equal(readRights()?.storage, `${image}\n<p>More.</p>`);
  });

  it('keeps an image of the web whose address Confluence completes', async () => {
    const { dependencies, project, services, editRights, readRights } = await setUpCopiedPages();
    const image = '<ac:image><ri:url ri:value="/download/a.png" /></ac:image>';
    changeRemotePage(services, '101', { storage: image });
    await syncConfluence(dependencies, project.id);
    editRights('More.');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.equal(readRights()?.storage, `${image}\n<p>More.</p>`);
  });

  it('updates the attachment of an image drawn again, though the text is the same', async () => {
    const { dependencies, project, writeImage, readRights, findRightsState } = await setUpCopiedPages();
    writeImage('media/101/diagram.png', NEW_PNG);
    const before = findRightsState();

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(
      { before, attachments: readRights()?.attachments, version: readRights()?.version, after: findRightsState() },
      { before: 'changed', attachments: [{ ...DIAGRAM, content: NEW_PNG }], version: 3, after: 'synced' },
    );
  });

  it('pushes a page copied before devaim kept the hash of the images', async () => {
    const { dependencies, project, confluenceMirror, editRights, readRights, listAttachments, findRightsState } = await setUpCopiedPages();
    forgetHashes(confluenceMirror, project);
    editRights('More.');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(
      { attachments: listAttachments()?.length, version: readRights()?.version, state: findRightsState() },
      { attachments: 1, version: 3, state: 'synced' },
    );
  });

  it('keeps the captions that such a copy does not have, until a sync brings them', async () => {
    const { dependencies, project, services, confluenceMirror, writeImage, editRights, readRights } = await setUpCopiedPages();
    const caption = '<ac:caption>How it goes</ac:caption>';
    changeRemotePage(services, '101', { storage: DIAGRAM_STORAGE.replace('</ac:image>', `${caption}</ac:image>`) });
    forgetHashes(confluenceMirror, project);
    writeImage('media/101/flow.png', NEW_PNG);
    editRights('![](../media/101/flow.png)');
    const createConfluenceGateway = replaceCalls(() => ({ updatePage: () => Promise.reject(new Error('No network')) }));
    await assert.rejects(() => pushConfluencePage({ ...dependencies, createConfluenceGateway }, project.id, '101'), /No network/);

    const hasCaption: Array<boolean | undefined> = [];
    for (const words of ['One.', 'Two.']) {
      editRights(words);
      await pushConfluencePage(dependencies, project.id, '101');
      hasCaption.push(readRights()?.storage.includes(caption));
    }
    await syncConfluence(dependencies, project.id);

    assert.deepEqual([hasCaption, confluenceMirror.readPage(project, '101')?.includes('"How it goes"')], [[true, true], true]);
  });

  it('is done with an image drawn again that Confluence already has', async () => {
    const { dependencies, project, services, writeImage, findRightsState } = await setUpCopiedPages();
    writeImage('media/101/diagram.png', NEW_PNG);
    changeRemotePage(services, '101', { attachments: [{ ...DIAGRAM, content: NEW_PNG }] });

    await pushConfluencePage(dependencies, project.id, '101');
    const oncePushed = findRightsState();
    writeImage('media/101/diagram.png', OTHER_PNG);

    assert.deepEqual(
      { details: listDetailKeys(dependencies.confirmation.requests), oncePushed, onceRedrawn: findRightsState() },
      { details: [[]], oncePushed: 'synced', onceRedrawn: 'changed' },
    );
  });

  it('gives its new title and version to the page only, and asks for the version that it replaces', async () => {
    const { dependencies, project, confluenceMirror } = await setUpCopiedPages();
    confluenceMirror.writePage(project, '101', '# Rights and duties\n\nSource: https://x.test/101\n\nLeads.\n');

    const tree = await pushConfluencePage(dependencies, project.id, '101');

    assert.ok(tree);
    assert.deepEqual(
      [tree.root, ...tree.root.children].map(({ title, version, baseVersion }) => [title, version, baseVersion]),
      [
        ['Spec: weekly reminders', 3, 3],
        ['Rights and duties', 3, 3],
        ['Rate limit', 1, 1],
      ],
    );
    assert.deepEqual(dependencies.confirmation.requests[0]?.details?.[0], text('dri.confluencePages.pushDetails', { version: 2 }));
  });

  it('leaves alone an image that changed on Confluence and not here, though the text changed here', async () => {
    const { dependencies, project, services, editRights, listAttachments } = await setUpCopiedPages();
    editRights('More.');
    changeRemotePage(services, '101', { attachments: [{ ...DIAGRAM, content: OTHER_PNG }] });
    await syncConfluence(dependencies, project.id);

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(listDetailKeys(dependencies.confirmation.requests), [[]]);
    assert.deepEqual(listAttachments(), [['diagram.png', OTHER_PNG.toString()]]);
  });

  it('pushes a new image of the web by its address', async () => {
    const { dependencies, project, editRights, readRights, listAttachments } = await setUpCopiedPages();
    editRights('![](https://x.test/flow.png)');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.match(readRights()?.storage ?? '', /<ac:image><ri:url ri:value="https:\/\/x\.test\/flow\.png" \/><\/ac:image>$/);
    assert.equal(listAttachments()?.length, 1);
  });

  it('keeps an image of the page whose copy is gone', async () => {
    const { dependencies, project, editRights, readRights } = await setUpCopiedPages();
    fs.rmSync(buildMirrorPath(project, 'media/101/diagram.png'));
    editRights('More.');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.match(readRights()?.storage ?? '', /<ac:image ac:alt="Diagram"><ri:attachment ri:filename="diagram\.png" \/><\/ac:image>/);
  });

  itParam(
    'refuses ${value.label} before it asks, and names it',
    [
      { label: 'an image elsewhere in the project', source: '../../flow.png', named: '../../flow.png' },
      { label: 'an image of another page', source: '../media/102/flow.png', named: '../media/102/flow.png' },
      { label: 'one of another page under a name of this one', source: '../media/102/diagram.png', named: '../media/102/diagram.png' },
      { label: 'an image that is not there', source: '../media/101/gone.png', named: '../media/101/gone.png' },
      { label: 'an image elsewhere on the computer', source: 'file:///tmp/flow.png', named: 'file:///tmp/flow.png' },
      { label: 'a link that leads out of the folder', source: '../media/101/link.png', named: '../media/101/link.png' },
      { label: 'a folder', source: '../media/101/folder.png', named: '../media/101/folder.png' },
      {
        label: 'an image that the text holds',
        source: `data:image/png;base64,${'A'.repeat(200)}`,
        named: `data:image/png;base64,${'A'.repeat(58)}…`,
      },
    ],
    async ({ source, named }) => {
      const { dependencies, project, writeImage, editRights, readRights } = await setUpCopiedPages();
      const outside = path.join(createTemporaryDirectory(), 'secret.png');
      fs.writeFileSync(outside, NEW_PNG);
      writeImage('media/102/flow.png', NEW_PNG);
      fs.symlinkSync(outside, buildMirrorPath(project, 'media/101/link.png'));
      fs.mkdirSync(buildMirrorPath(project, 'media/101/folder.png'));
      editRights(`![](${source})`);

      const act = () => pushConfluencePage(dependencies, project.id, '101');

      await assert.rejects(act, isFailure('errors.confluence.imageNotInFolder', { image: named, folder: '.devaim/confluence/media/101/' }));
      assert.deepEqual([dependencies.confirmation.requests.length, readRights()?.version, readRights()?.attachments?.length], [0, 2, 1]);
    },
  );

  it('sends no image through a folder that leads elsewhere', async () => {
    const { dependencies, project, editRights } = await setUpCopiedPages();
    const outside = createTemporaryDirectory();
    fs.writeFileSync(path.join(outside, 'secret.png'), NEW_PNG);
    fs.rmSync(buildMirrorPath(project, 'media/101'), { recursive: true });
    fs.symlinkSync(outside, buildMirrorPath(project, 'media/101'));
    editRights('![](../media/101/secret.png)');

    const act = () => pushConfluencePage(dependencies, project.id, '101');

    await assert.rejects(act, isFailure('errors.confluence.imageNotInFolder'));
  });

  itParam(
    'never replaces an image that the user did not see: ${value.label}',
    [
      { label: 'one that the page does not show', remote: 'flow.png', link: '![](../media/101/flow.png)' },
      { label: 'one that changed on Confluence too', remote: 'diagram.png', link: 'More.' },
    ],
    async ({ remote, link }) => {
      const { dependencies, project, services, writeImage, editRights, listAttachments } = await setUpCopiedPages();
      writeImage(`media/101/${remote}`, NEW_PNG);
      editRights(link);
      const others = [DIAGRAM, { ...DIAGRAM, id: 'att-2', title: 'flow.png' }].map((attachment) => ({ ...attachment, content: OTHER_PNG }));
      changeRemotePage(services, '101', { attachments: others });

      const act = () => pushConfluencePage(dependencies, project.id, '101');

      await assert.rejects(act, isFailure('errors.confluence.otherImage', { image: remote }));
      assert.deepEqual(
        [dependencies.confirmation.requests.length, listAttachments()],
        [0, others.map(({ title }) => [title, OTHER_PNG.toString()])],
      );
    },
  );

  itParam<{ label: string; change: Partial<FakeConfluencePage>; error: MessageKey }>(
    'sends nothing when Confluence changes behind the question: ${value.label}',
    [
      { label: 'the page', change: { version: 3 }, error: 'errors.confluence.newerVersion' },
      { label: 'the image', change: { attachments: [{ ...DIAGRAM, content: OTHER_PNG }] }, error: 'errors.confluence.otherImage' },
    ],
    async ({ change, error }) => {
      const { dependencies, project, services, writeImage, editRights, readRights } = await setUpCopiedPages();
      writeImage('media/101/diagram.png', NEW_PNG);
      editRights('More.');
      const confirmation: Confirmation = {
        confirm: () => {
          changeRemotePage(services, '101', change);
          return Promise.resolve(true);
        },
      };
      const before = { ...readRights(), ...change };

      const act = () => pushConfluencePage({ ...dependencies, confirmation }, project.id, '101');

      await assert.rejects(act, isFailure(error));
      assert.deepEqual(readRights(), before);
    },
  );

  it('refuses a file that is no image, whatever its name', async () => {
    const { dependencies, project, writeImage, editRights, listAttachments } = await setUpCopiedPages();
    writeImage('media/101/notes.png', Buffer.from('# Notes'));
    editRights('![](../media/101/notes.png)');

    const act = () => pushConfluencePage(dependencies, project.id, '101');

    await assert.rejects(act, isFailure('errors.confluence.notAnImage', { image: 'notes.png' }));
    assert.deepEqual([dependencies.confirmation.requests.length, listAttachments()?.length], [0, 1]);
  });

  it('gives an image five minutes, then says that Confluence did not answer', async () => {
    const { dependencies, project, writeImage } = await setUpCopiedPages();
    writeImage('media/101/diagram.png', NEW_PNG);
    const createConfluenceGateway = replaceCalls((gateway) => ({
      uploadAttachment: async (upload) => {
        const timeout = mock.method(AbortSignal, 'timeout', (delay: number) =>
          delay === 5 * 60 * 1000 ? AbortSignal.abort(new DOMException('Too late', 'TimeoutError')) : new AbortController().signal,
        );
        await gateway.uploadAttachment(upload).finally(() => timeout.mock.restore());
      },
    }));

    const act = () => pushConfluencePage({ ...dependencies, createConfluenceGateway }, project.id, '101');

    const reason = { key: 'errors.confluence.noAnswer', params: {} };
    await assert.rejects(act, isFailure('errors.confluence.imageNotSent', { image: 'diagram.png', error: reason }));
  });

  it('says which image Confluence refuses, does not push the page, and sends both the next time', async () => {
    const { dependencies, project, writeImage, editRights, readRights, listAttachments, findRightsState } = await setUpCopiedPages();
    writeImage('media/101/flow.png', NEW_PNG);
    editRights('![](../media/101/flow.png)');
    const path = '/wiki/rest/api/content/101/child/attachment';
    const refusal = new UserFacingError('errors.confluence.httpError', { status: 403, path });
    const createConfluenceGateway = replaceCalls(() => ({ uploadAttachment: () => Promise.reject(refusal) }));

    const act = () => pushConfluencePage({ ...dependencies, createConfluenceGateway }, project.id, '101');

    await assert.rejects(act, isFailure('errors.confluence.imageNotSent', { image: 'flow.png', error: refusal.text }));
    const onceRefused = [readRights()?.version, findRightsState()];
    await pushConfluencePage(dependencies, project.id, '101');
    assert.deepEqual([onceRefused, listAttachments()?.length], [[2, 'changed'], 2]);
  });

  it('tells of an image that the first sync could not copy, though a later sync could', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpCopiedPages();
    changeRemotePage(services, '102', { storage: `<p>Limit.</p>${DIAGRAM_STORAGE}`, attachments: [DIAGRAM] });
    const createConfluenceGateway = replaceCalls(() => ({ fetchPageAttachments: () => Promise.reject(new Error('429')) }));
    await syncConfluence({ ...dependencies, createConfluenceGateway }, project.id);
    confluenceMirror.writePage(project, '102', '# Rate limit\n\nFive.\n');
    await syncConfluence(dependencies, project.id);

    await pushConfluencePage(dependencies, project.id, '102');

    assert.deepEqual(listDetailKeys(dependencies.confirmation.requests), [[['dri.confluencePages.pushRemovesElements', { count: 1 }]]]);
  });

  it('tells no more of the elements that a first push removed', async () => {
    const { dependencies, project, services } = await setUpCopiedPages();
    const missing = '<ac:image><ri:attachment ri:filename="missing.png" /></ac:image>';
    changeRemotePage(services, '101', { storage: `<p>Leads.</p><ac:structured-macro ac:name="toc" />${missing}${DIAGRAM_STORAGE}` });
    await syncConfluence(dependencies, project.id);
    const edit = (words: string) => dependencies.confluenceMirror.writePage(project, '101', `# Rights\n\n${words}\n`);
    edit('One.');
    await pushConfluencePage(dependencies, project.id, '101');
    edit('Two.');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(listDetailKeys(dependencies.confirmation.requests), [[['dri.confluencePages.pushRemovesElements', { count: 2 }]], []]);
  });
});

describe('a push and a discard whose image changes behind the question', () => {
  itParam(
    'stop: ${value.name}',
    [
      { name: 'push', change: pushConfluencePage },
      { name: 'discard', change: discardConfluenceChanges },
    ],
    async ({ change }) => {
      const { dependencies, project, writeImage, readRights } = await setUpCopiedPages();
      writeImage('media/101/diagram.png', NEW_PNG);
      const confirmation: Confirmation = {
        confirm: () => {
          writeImage('media/101/diagram.png', OTHER_PNG);
          return Promise.resolve(true);
        },
      };

      const act = () => change({ ...dependencies, confirmation }, project.id, '101');

      await assert.rejects(act, isFailure('errors.confluence.changedMeanwhile'));
      assert.deepEqual([readRights()?.version, fs.readFileSync(buildMirrorPath(project, 'media/101/diagram.png'))], [2, OTHER_PNG]);
    },
  );
});

describe('discardConfluenceChanges, with an image drawn again', () => {
  it('gives the one of Confluence back with the next sync, and keeps the others', async () => {
    const { dependencies, project, writeImage, findRightsState } = await setUpCopiedPages();
    writeImage('media/101/diagram.png', NEW_PNG);
    writeImage('media/101/flow.png', NEW_PNG);

    await discardConfluenceChanges(dependencies, project.id, '101');
    const onceDiscarded = [findRightsState(), listMirrorFiles(project).filter((file) => file.startsWith('media'))];
    await syncConfluence(dependencies, project.id);

    assert.deepEqual(onceDiscarded, ['synced', ['media/101/flow.png']]);
    assert.deepEqual(fs.readFileSync(buildMirrorPath(project, 'media/101/diagram.png')), SAMPLE_PNG);
  });
});

describe('syncConfluence, with images', () => {
  itParam(
    'keeps an image drawn again, with the text of its page: ${value.state}',
    [
      { state: 'changed', remote: {} },
      { state: 'conflict', remote: { version: 3, storage: `<p>Nobody.</p>${DIAGRAM_STORAGE}` } },
    ],
    async ({ state, remote }) => {
      const { dependencies, project, services, confluenceMirror, writeImage } = await setUpCopiedPages();
      const text = confluenceMirror.readPage(project, '101');
      writeImage('media/101/diagram.png', NEW_PNG);
      changeRemotePage(services, '101', remote);

      await syncConfluence(dependencies, project.id);
      const tree = await syncConfluence(dependencies, project.id);

      assert.deepEqual(
        [findLocalState(tree, '101'), confluenceMirror.readPage(project, '101'), confluenceMirror.readSyncedPage(project, '101')],
        [state, text, text],
      );
      assert.deepEqual(fs.readFileSync(buildMirrorPath(project, 'media/101/diagram.png')), NEW_PNG);
    },
  );

  it('keeps an image drawn again when its page leaves Confluence, and marks the page', async () => {
    const { dependencies, project, services, writeImage } = await setUpCopiedPages();
    writeImage('media/101/diagram.png', NEW_PNG);
    changeRemotePage(services, '100', { children: ['102'] });

    await syncConfluence(dependencies, project.id);
    const tree = await syncConfluence(dependencies, project.id);

    assert.equal(findLocalState(tree, '101'), 'left');
    assert.deepEqual(fs.readFileSync(buildMirrorPath(project, 'media/101/diagram.png')), NEW_PNG);
  });

  it('copies an image whose name Confluence writes with named characters, and pushes it as it was', async () => {
    const { dependencies, project, services, editRights, readRights } = await setUpCopiedPages();
    const image = '<ac:image ac:width="300"><ri:attachment ri:filename="Capture d&rsquo;&eacute;cran &agrave; 10.png" /></ac:image>';
    changeRemotePage(services, '101', { storage: image, attachments: [{ ...DIAGRAM, title: 'Capture d’écran à 10.png' }] });
    await syncConfluence(dependencies, project.id);
    editRights('More.');

    await pushConfluencePage(dependencies, project.id, '101');

    assert.deepEqual(
      [listMirrorFiles(project).filter((file) => file.startsWith('media')), listDetailKeys(dependencies.confirmation.requests)],
      [['media/101/Capture d’écran à 10.png'], [[]]],
    );
    assert.equal(readRights()?.storage, `${image}\n<p>More.</p>`);
  });

  it('takes the new image of Confluence when nothing changed here', async () => {
    const { dependencies, project, services } = await setUpCopiedPages();
    changeRemotePage(services, '101', { attachments: [{ ...DIAGRAM, content: OTHER_PNG }] });

    const tree = await syncConfluence(dependencies, project.id);

    assert.equal(findLocalState(tree, '101'), 'synced');
    assert.deepEqual(fs.readFileSync(buildMirrorPath(project, 'media/101/diagram.png')), OTHER_PNG);
  });

  it('keeps an image added since the last sync, as its text may not be saved yet, until its page leaves', async () => {
    const { dependencies, project, services, writeImage } = await setUpCopiedPages();
    const listImages = () => listMirrorFiles(project).filter((file) => file.startsWith('media'));
    writeImage('media/101/flow.png', NEW_PNG);
    changeRemotePage(services, '101', { version: 3, storage: '<p>No image.</p>' });

    await syncConfluence(dependencies, project.id);
    const onceSynced = listImages();
    changeRemotePage(services, '100', { children: ['102'] });
    await syncConfluence(dependencies, project.id);

    assert.deepEqual({ onceSynced, onceGone: listImages() }, { onceSynced: ['media/101/flow.png'], onceGone: [] });
  });

  it('deletes the image that a push took out of the page', async () => {
    const { dependencies, project, confluenceMirror } = await setUpCopiedPages();
    confluenceMirror.writePage(project, '101', '# Rights\n\nNo image.\n');
    await pushConfluencePage(dependencies, project.id, '101');

    await syncConfluence(dependencies, project.id);

    assert.deepEqual(
      listMirrorFiles(project).filter((file) => file.startsWith('media')),
      [],
    );
  });

  it('deletes the old images of a copy made before devaim kept their hash', async () => {
    const { dependencies, project, services, confluenceMirror } = await setUpCopiedPages();
    forgetHashes(confluenceMirror, project);
    changeRemotePage(services, '101', { version: 3, storage: '<p>No image.</p>' });

    await syncConfluence(dependencies, project.id);

    assert.deepEqual(
      listMirrorFiles(project).filter((file) => file.startsWith('media')),
      [],
    );
  });

  itParam(
    'sees an image drawn again with ${value.label}',
    [
      { label: 'the same size', content: Buffer.concat([SAMPLE_PNG.subarray(0, -4), Buffer.alloc(4, 1)]), isSameTime: false },
      { label: 'the time of the old one', content: NEW_PNG, isSameTime: true },
    ],
    async ({ content, isSameTime }) => {
      const { project, writeImage, findRightsState } = await setUpCopiedPages();
      const filePath = buildMirrorPath(project, 'media/101/diagram.png');
      const longAgo = new Date('2026-01-01T00:00:00.000Z');
      fs.utimesSync(filePath, longAgo, longAgo);
      const before = findRightsState();

      writeImage('media/101/diagram.png', content);
      if (isSameTime) fs.utimesSync(filePath, longAgo, longAgo);

      assert.deepEqual([before, findRightsState()], ['synced', 'changed']);
    },
  );

  it('tells apart the images of two projects', async () => {
    const { project, confluenceMirror, writeImage } = await setUpCopiedPages();
    const other = generateProject({ worktreePath: createTemporaryDirectory() });
    const image = { pageId: '101', fileName: 'diagram.png' };
    writeImage('media/101/diagram.png', NEW_PNG);

    const hashes = [project, other].map((owner) => confluenceMirror.hashImage(owner, image));

    assert.deepEqual([typeof hashes[0], hashes[1]], ['string', null]);
  });

  it('takes no image for a local change after a sync that stopped half way', async () => {
    const { dependencies, project, services } = await setUpCopiedPages();
    const newAttachments = [
      { ...DIAGRAM, content: OTHER_PNG },
      { ...DIAGRAM, id: 'att-2', title: 'flow.png' },
    ];
    changeRemotePage(services, '101', {
      version: 3,
      storage: DIAGRAM_STORAGE + DIAGRAM_STORAGE.replace('diagram', 'flow'),
      attachments: newAttachments,
    });
    const files = createDevaimFileStore();
    const confluenceMirror = createConfluenceMirror({
      ...files,
      writeBinary: (target, relativePath, content) => {
        if (relativePath.endsWith('flow.png')) throw new Error('ENOSPC: no space left on device');
        files.writeBinary(target, relativePath, content);
      },
    });
    await assert.rejects(() => syncConfluence({ ...dependencies, confluenceMirror }, project.id), /ENOSPC/);

    const tree = await syncConfluence(dependencies, project.id);

    assert.deepEqual([findLocalState(tree, '101'), tree && findPageNode(tree.root, '101')?.baseVersion], ['synced', 3]);
  });
});

describe('createPageImage', () => {
  it('stores the image under a name of its own in the folder of its page, and returns the link to it', async () => {
    const { dependencies, project, confluenceMirror } = await setUpCopiedPages();
    const page = { projectId: project.id, pageId: '101' };
    const store = (bytes: Buffer) =>
      createPageImage({ ...dependencies, devaimFiles: createDevaimFileStore() }, page, {
        name: 'Row limit.png',
        bytes: new Uint8Array(bytes),
      });

    const links = [store(NEW_PNG), store(OTHER_PNG)];

    const names = links.map((link) => /^\.\.\/media\/101\/(Row-limit-[0-9a-f]{8}\.png)$/.exec(link)?.[1] ?? '');
    assert.equal(new Set(names).size, 2);
    assert.deepEqual(
      names.map((fileName) => confluenceMirror.readImage(project, { pageId: '101', fileName })),
      [NEW_PNG, OTHER_PNG],
    );
  });

  itParam(
    'refuses ${value.label}, and stores nothing',
    [
      {
        label: 'a file that is no image',
        pageId: '101',
        name: 'notes.png',
        bytes: Buffer.from('# Notes'),
        error: 'errors.review.unsupportedImage',
      },
      {
        label: 'a page that leads elsewhere',
        pageId: '../pages',
        name: 'a.png',
        bytes: NEW_PNG,
        error: 'Invalid Confluence page id ../pages.',
      },
    ],
    async ({ pageId, name, bytes, error }) => {
      const { dependencies, project } = await setUpCopiedPages();
      const before = listMirrorFiles(project);

      const act = () =>
        createPageImage(
          { ...dependencies, devaimFiles: createDevaimFileStore() },
          { projectId: project.id, pageId },
          { name, bytes: new Uint8Array(bytes) },
        );

      assert.throws(act, { message: error });
      assert.deepEqual(listMirrorFiles(project), before);
    },
  );
});
