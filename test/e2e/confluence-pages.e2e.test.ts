import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { FakeConfluenceAttachment, FakeConfluencePage } from '#test-support/fake-services.ts';
import { itParam } from '#test-support/it-param.ts';
import { waitForDevaimFile } from './support/devaim-files.ts';
import { readImageWidth } from './support/images.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const DRI_ISSUE = { number: 102, title: 'Weekly reminders by team lead' };
// The pages of Confluence, by the title that the list shows: the first one is the root.
const PAGE_IDS = { 'Spec: weekly reminders': '100', Rights: '101', 'Rate limit': '102' } as const;
const LIMIT_TEXT = 'To define. See the mockups.';
const CARD_HEIGHT = 560;
// The bar of the editor moves the text 38 pixels down.
const NEAR_PX = 60;
const QUESTION = 'The agent changed this file while you were editing it.';
const NEWER_VERSION = 'Confluence has a newer version of this page.';
// Longer than what a change of the user takes to reach its file: the editor saves 0.8 s after the last key.
const SETTLE_MS = 1200;
const SHORT_TIMEOUT_MS = 4000;
// Two images, 1 pixel and 8 pixels wide.
const SMALL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const WIDE_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGOwbvqGFTEMpAQAxA9RkQE5O6UAAAAASUVORK5CYII=';
const FLOW: FakeConfluenceAttachment = {
  id: 'att-1',
  title: 'flow.png',
  mediaType: 'image/png',
  content: Buffer.from(SMALL_PNG, 'base64'),
};
const FLOW_IMAGE =
  '<ac:image ac:align="center" ac:width="300" ac:alt="The flow"><ri:attachment ri:filename="flow.png" /><ac:caption><p>How it goes</p></ac:caption></ac:image>';

type PageTitle = keyof typeof PAGE_IDS;

describe('Confluence pages', () => {
  it('links a page, once its address is one of Confluence, and copies it with its subpages', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: DRI_ISSUE.title, typeLabel: 'domain.projectTypes.dri.label' });
    const panel = findPanel(devaim);
    const address = panel.getByRole('textbox', { name: 'Confluence page URL' });

    await address.fill('https://example.com/page');
    await findButton(devaim, 'Link page').click();
    const reason = await panel.getByRole('alert').filter({ hasText: 'Paste a Confluence page URL' }).textContent();
    await address.fill(buildPageUrl(devaim, '100'));
    await findButton(devaim, 'Link page').click();
    await findPage(devaim, 'Rights').click();
    await findReader(devaim).getByText('Ask Legal.').waitFor();

    assert.deepEqual(
      {
        reason,
        pages: await listPages(devaim),
        current: await listCurrentPages(devaim),
        sync: await panel.getByText(/^Synced/).textContent(),
      },
      {
        reason: 'Paste a Confluence page URL, such as https://….atlassian.net/wiki/spaces/KEY/pages/123456/Title.',
        pages: ['Spec: weekly reminders', 'Rights', 'Rate limit'],
        current: ['Rights'],
        sync: 'Synced just now',
      },
    );
  });

  it('pushes a page that the user edited, once the user confirms', async () => {
    const devaim = await launchWithPages();
    await editPage(devaim, 'Rate limit');
    await typeAfter(devaim, LIMIT_TEXT, ' Five a week.');
    await waitForSave(devaim, 'Rate limit', 'Five a week.');
    await findButton(devaim, 'Done editing').click();
    await findReader(devaim).getByText('Five a week.').waitFor();
    const onceEdited = await listPages(devaim);
    await answerNextConfirmation(devaim.app, true);

    await findButton(devaim, 'Push to Confluence').click();
    await findPanel(devaim).getByText('Pushed to Confluence.').waitFor();

    const pushed = devaim.services.confluencePages.get(PAGE_IDS['Rate limit']);
    assert.deepEqual(
      {
        onceEdited,
        question: (await listShownConfirmations(devaim.app)).map(({ message }) => message),
        pages: await listPages(devaim),
        version: pushed?.version,
        isTextPushed: pushed?.storage.includes('Five a week.'),
        canPushAgain: await findButton(devaim, 'Push to Confluence').isEnabled(),
      },
      {
        onceEdited: ['Spec: weekly reminders', 'Rights', 'Rate limit Changed'],
        question: ['Push "Rate limit" to Confluence?'],
        pages: ['Spec: weekly reminders', 'Rights', 'Rate limit'],
        version: 2,
        isTextPushed: true,
        canPushAgain: false,
      },
    );
  });

  it('refuses to push over a newer version, and gets it once the user discards the local changes', async () => {
    const devaim = await launchWithPages();
    await findPage(devaim, 'Rate limit').click();
    writePage(devaim, 'Rate limit', '# Rate limit\n\nFive a week.\n');
    await findButton(devaim, 'Sync now').click();
    await findPage(devaim, 'Rate limit', 'Changed').waitFor();
    changeRemotePage(devaim, 'Rate limit', { version: 2, storage: '<p>Ten a week, says Legal.</p>' });

    await findButton(devaim, 'Push to Confluence').click();
    await findPanel(devaim).getByRole('alert').filter({ hasText: NEWER_VERSION }).waitFor();
    await findButton(devaim, 'Sync now').click();
    await findPage(devaim, 'Rate limit', 'Conflict').waitFor();
    const inConflict = {
      canPush: await findButton(devaim, 'Push to Confluence').isEnabled(),
      text: await findReader(devaim).getByText('Five a week.').isVisible(),
    };
    await answerNextConfirmation(devaim.app, true);
    await findButton(devaim, 'Discard local changes').click();
    await findReader(devaim).getByText('Ten a week, says Legal.').waitFor();

    assert.deepEqual(
      { inConflict, pages: await listPages(devaim), version: devaim.services.confluencePages.get(PAGE_IDS['Rate limit'])?.version },
      { inConflict: { canPush: false, text: true }, pages: ['Spec: weekly reminders', 'Rights', 'Rate limit'], version: 2 },
    );
  });

  it('saves what the user typed right before another page shows', async () => {
    const devaim = await launchWithPages();
    await editPage(devaim, 'Rate limit');

    await typeAfter(devaim, LIMIT_TEXT, ' Five a week.');
    await findPage(devaim, 'Rights').click();
    await findReader(devaim).getByText('Ask Legal.').waitFor();

    assert.deepEqual(
      { isSaved: readPage(devaim, 'Rate limit').includes('Five a week.'), current: await listCurrentPages(devaim) },
      { isSaved: true, current: ['Rights'] },
    );
  });

  it('says why a sync failed, and keeps the pages', async () => {
    const devaim = await launchWithPages();
    await answerMainProcessCalls(devaim.app, 'syncConfluence', [{ error: 'Confluence answered 500 for /wiki.' }]);

    await findButton(devaim, 'Sync now').click();
    await findPanel(devaim).getByText('Sync failed: Confluence answered 500 for /wiki.').waitFor();

    assert.deepEqual(await listPages(devaim), ['Spec: weekly reminders', 'Rights', 'Rate limit']);
  });

  it('shows what the agent writes in the page on screen, after any number of syncs', async () => {
    const devaim = await launchWithPages();
    await findPage(devaim, 'Rate limit').click();
    await findReader(devaim).getByText(LIMIT_TEXT).waitFor();
    changeRemotePage(devaim, 'Rate limit', { version: 2, storage: '<p>Ten a week, says Legal.</p>' });
    await findButton(devaim, 'Sync now').click();
    await findReader(devaim).getByText('Ten a week, says Legal.').waitFor();

    writePage(devaim, 'Rate limit', '# Rate limit\n\nFive a week.\n');
    await findReader(devaim).getByText('Five a week.').waitFor({ timeout: SHORT_TIMEOUT_MS });
    await findPage(devaim, 'Rate limit', 'Changed').waitFor({ timeout: SHORT_TIMEOUT_MS });

    assert.equal(await findButton(devaim, 'Push to Confluence').isEnabled(), true);
  });

  itParam(
    'keeps the place from the page to the editor, then behind the question of ${value}, where the page stays on Cancel',
    ['Push to Confluence', 'Discard local changes'],
    async (action) => {
      const devaim = await launchWithPages((session) =>
        changeRemotePage(session, 'Rate limit', { storage: buildLongStorage('Limit', 60) }),
      );
      await findPage(devaim, 'Rate limit').click();
      const lineToRead = findReader(devaim).getByText('Limit 40', { exact: true });
      await lineToRead.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      const topOnPage = await readTop(lineToRead);
      await findButton(devaim, 'Edit').click();
      const lineToEdit = findText(devaim).getByText('Limit 40', { exact: true });
      await lineToEdit.waitFor();
      await waitUntil(async () => Math.abs((await readTop(lineToEdit)) - topOnPage) < NEAR_PX, SHORT_TIMEOUT_MS);
      const topInEditor = await readTop(lineToEdit);
      await typeAfter(devaim, 'Limit 40', ' Mine.');
      const top = await readTop(findText(devaim).getByText('Limit 40 Mine.'));
      await answerNextConfirmation(devaim.app, false);
      await waitForSave(devaim, 'Rate limit', 'Mine.');

      await findButton(devaim, action).click();
      const line = findReader(devaim).getByText('Limit 40 Mine.');
      await line.waitFor({ timeout: SHORT_TIMEOUT_MS });

      assert.deepEqual(
        {
          isEditing: await findButton(devaim, 'Done editing').isVisible(),
          isNearInEditor: Math.abs(topInEditor - topOnPage) < NEAR_PX,
          isNearOnPage: Math.abs((await readTop(line)) - top) < NEAR_PX,
          pages: await listPages(devaim),
        },
        { isEditing: false, isNearInEditor: true, isNearOnPage: true, pages: ['Spec: weekly reminders', 'Rights', 'Rate limit Changed'] },
      );
    },
  );

  it('stays in the editor while the text cannot be saved, says why, and pushes nothing', async () => {
    const devaim = await launchWithPages();
    await editPage(devaim, 'Rate limit');
    await typeAfter(devaim, LIMIT_TEXT, ' Five a week.');
    writePage(devaim, 'Rate limit', '# Rate limit\n\nFrom the agent.\n');
    await findPanel(devaim).getByText(QUESTION, { exact: true }).waitFor();
    await answerNextConfirmation(devaim.app, true);

    for (const leave of [findButton(devaim, 'Done editing'), findPage(devaim, 'Rights'), findButton(devaim, 'Push to Confluence')]) {
      await leave.click();
      await wait(SETTLE_MS / 2);
    }
    await findPanel(devaim)
      .getByRole('alert')
      .filter({ hasText: 'Load the agent version or keep yours first.' })
      .waitFor({ timeout: SHORT_TIMEOUT_MS });
    const whileAsked = {
      current: await listCurrentPages(devaim),
      hasText: (await findText(devaim).innerText()).includes('Five a week.'),
      file: readPage(devaim, 'Rate limit'),
    };
    await findButton(devaim, 'Keep my version').click();
    await waitForSave(devaim, 'Rate limit', 'Five a week.');

    assert.deepEqual(whileAsked, { current: ['Rate limit Changed'], hasText: true, file: '# Rate limit\n\nFrom the agent.\n' });
  });

  it('keeps what the user typed right before devaim quits, and opens its page again', async () => {
    const devaim = await launchWithPages();
    await editPage(devaim, 'Rate limit');

    await typeAfter(devaim, LIMIT_TEXT, ' Five a week.');
    await devaim.restart();
    await findText(devaim).getByText('Five a week.').waitFor({ timeout: SHORT_TIMEOUT_MS });
    await waitForSave(devaim, 'Rate limit', 'Five a week.');

    await findPage(devaim, 'Rate limit', 'Changed').waitFor();
    assert.deepEqual(await listCurrentPages(devaim), ['Rate limit Changed']);
  });

  it('pushes once on a double click, and does nothing else meanwhile', async () => {
    const devaim = await launchWithPages();
    await findPage(devaim, 'Rate limit').click();
    writePage(devaim, 'Rate limit', '# Rate limit\n\nFive a week.\n');
    await findButton(devaim, 'Sync now').click();
    await findPage(devaim, 'Rate limit', 'Changed').waitFor();
    await answerNextConfirmation(devaim.app, true);
    const countPushes = await countMainProcessCalls(devaim.app, 'pushConfluencePage');
    const countSyncs = await countMainProcessCalls(devaim.app, 'syncConfluence');
    const release = await holdMainProcessCalls(devaim.app, 'pushConfluencePage');

    await findButton(devaim, 'Push to Confluence').dblclick();
    await findButton(devaim, 'Sync now').click({ force: true });
    await release();
    await findPanel(devaim).getByText('Pushed to Confluence.').waitFor();

    assert.deepEqual(
      {
        pushes: await countPushes(),
        syncs: await countSyncs(),
        version: devaim.services.confluencePages.get(PAGE_IDS['Rate limit'])?.version,
        isAlertShown: await findPanel(devaim).getByRole('alert').filter({ hasText: /./ }).isVisible(),
      },
      { pushes: 1, syncs: 0, version: 2, isAlertShown: false },
    );
  });

  it('says why a page cannot be read, in place of the page before', async () => {
    const devaim = await launchWithPages(undefined, { awaitedPage: 'Rights' });
    // The page that the first sync copied can be read once more meanwhile.
    const failure = { error: 'EACCES: permission denied' };
    await answerMainProcessCalls(devaim.app, 'readDevaimFile', [failure, failure]);

    await findPage(devaim, 'Rights').click();
    await findPanel(devaim).getByRole('alert').filter({ hasText: 'EACCES: permission denied' }).waitFor({ timeout: SHORT_TIMEOUT_MS });

    assert.equal(await findPanel(devaim).getByText('Team leads remind late members.').isVisible(), false);
  });

  it('scrolls a long page and a long list, each on its own inside the card, with the keyboard too', async () => {
    const devaim = await launchWithPages((session) => {
      const subpages = Array.from({ length: 40 }, (_, index) => String(200 + index));
      changeRemotePage(session, 'Spec: weekly reminders', { storage: buildLongStorage('Goal', 60), children: subpages });
      for (const id of subpages) {
        session.services.confluencePages.set(id, { title: `Page ${id}`, version: 1, storage: '<p>Text</p>', children: [] });
      }
    });
    const page = findPanel(devaim).getByRole('region', { name: 'Spec: weekly reminders', exact: true });
    await page.getByText('Goal 59').waitFor({ timeout: SHORT_TIMEOUT_MS });

    await page.focus();
    await devaim.page.keyboard.press('PageDown');
    await waitUntil(() => page.evaluate((element) => element.scrollTop > 0));

    const readBox = (element: Locator) =>
      element.evaluate(
        ({ scrollHeight, clientHeight }, limit) => ({
          isScrollable: scrollHeight > clientHeight,
          fits: clientHeight <= limit,
        }),
        CARD_HEIGHT,
      );
    assert.deepEqual(
      {
        page: await readBox(page),
        list: await readBox(findList(devaim)),
        listTop: await findList(devaim).evaluate(({ scrollTop }) => scrollTop),
      },
      { page: { isScrollable: true, fits: true }, list: { isScrollable: true, fits: true }, listTop: 0 },
    );
  });

  it('keeps the focus from the list to the editor and back, and after a push', async () => {
    const devaim = await launchWithPages();
    const press = async (button: Locator) => {
      await button.focus();
      await devaim.page.keyboard.press('Enter');
    };

    await press(findPage(devaim, 'Rate limit'));
    await findReader(devaim).getByText(LIMIT_TEXT).waitFor();
    const onceChosen = await waitForFocus(findPage(devaim, 'Rate limit'));
    await press(findButton(devaim, 'Edit'));
    await findText(devaim).getByText(LIMIT_TEXT).waitFor();
    const onceEditing = await waitForFocus(findButton(devaim, 'Done editing'));
    await typeAfter(devaim, LIMIT_TEXT, ' Five a week.');
    await waitForSave(devaim, 'Rate limit', 'Five a week.');
    await press(findButton(devaim, 'Done editing'));
    await findReader(devaim).getByText('Five a week.').waitFor();
    const onceDone = await waitForFocus(findButton(devaim, 'Edit'));
    await answerNextConfirmation(devaim.app, true);
    await press(findButton(devaim, 'Push to Confluence'));
    await findPanel(devaim).getByText('Pushed to Confluence.').waitFor();
    const oncePushed = await waitForFocus(findButton(devaim, 'Edit'));

    assert.deepEqual(
      { onceChosen, onceEditing, onceDone, oncePushed },
      { onceChosen: true, onceEditing: true, onceDone: true, oncePushed: true },
    );
  });

  it('sends the image that the user pastes with the push, and shows it again after a sync', async () => {
    const devaim = await launchWithPages();
    await editPage(devaim, 'Rate limit');
    await typeAfter(devaim, LIMIT_TEXT, ' Five a week.');
    await pasteImage(devaim);
    await waitForSave(devaim, 'Rate limit', '](../media/102/image-');
    await answerNextConfirmation(devaim.app, true);

    await findButton(devaim, 'Push to Confluence').click();
    await findPanel(devaim).getByText('Pushed to Confluence.').waitFor();
    const pushed = readRemotePage(devaim, 'Rate limit');
    await findButton(devaim, 'Sync now').click();
    await findPanel(devaim).getByText('Synced just now').waitFor();

    const [attachment] = pushed.attachments ?? [];
    assert.ok(attachment);
    assert.match(attachment.title, /^image-[0-9a-f]+\.png$/);
    assert.deepEqual(
      {
        details: (await listShownConfirmations(devaim.app)).map(({ detail }) => detail?.split('\n\n').slice(1)),
        sent: attachment.content.toString('base64'),
        isShownOnPage: pushed.storage.includes(`<ac:image><ri:attachment ri:filename="${attachment.title}" /></ac:image>`),
        width: await readImageWidth(findReader(devaim).getByRole('img')),
        pages: await listPages(devaim),
      },
      {
        details: [['Images to add or replace on Confluence: 1.']],
        sent: SMALL_PNG,
        isShownOnPage: true,
        width: 1,
        pages: ['Spec: weekly reminders', 'Rights', 'Rate limit'],
      },
    );
  });

  it('keeps the images of the page as they are on Confluence, and tells only what a push removes', async () => {
    const macro = '<ac:structured-macro ac:name="toc" />';
    const devaim = await launchWithPages((session) =>
      changeRemotePage(session, 'Rate limit', { storage: `<p>${LIMIT_TEXT}</p>${FLOW_IMAGE}${macro}`, attachments: [FLOW] }),
    );
    await editPage(devaim, 'Rate limit');
    await typeAfter(devaim, LIMIT_TEXT, ' Five a week.');
    await waitForSave(devaim, 'Rate limit', 'Five a week.');
    await answerNextConfirmation(devaim.app, true);

    await findButton(devaim, 'Push to Confluence').click();
    await findPanel(devaim).getByText('Pushed to Confluence.').waitFor();

    const [question] = await listShownConfirmations(devaim.app);
    const { storage } = readRemotePage(devaim, 'Rate limit');
    assert.match(question?.detail ?? '', /The page has 1 Confluence elements that devaim cannot copy/);
    assert.deepEqual(
      ['ac:align="center"', 'ac:width="300"', 'ac:alt="The flow"', '<ac:caption><p>How it goes</p></ac:caption>'].filter(
        (part) => !storage.includes(part),
      ),
      [],
    );
  });

  it('shows the image that the agent draws again, and sends it with the push', async () => {
    const devaim = await launchWithPages((session) =>
      changeRemotePage(session, 'Rate limit', { storage: `<p>${LIMIT_TEXT}</p>${FLOW_IMAGE}`, attachments: [{ ...FLOW }] }),
    );
    await findPage(devaim, 'Rate limit').click();
    const image = findReader(devaim).getByRole('img', { name: 'The flow' });
    await image.waitFor();
    // The files of the first sync are no longer news.
    await wait(SETTLE_MS);

    writeImage(devaim, 'Rate limit', 'flow.png', WIDE_PNG);
    await findPage(devaim, 'Rate limit', 'Changed').waitFor({ timeout: SHORT_TIMEOUT_MS });
    await waitUntil(async () => (await readImageWidth(image)) === 8);
    await answerNextConfirmation(devaim.app, true);
    await findButton(devaim, 'Push to Confluence').click();
    await findPanel(devaim).getByText('Pushed to Confluence.').waitFor();

    assert.deepEqual(
      {
        sent: readRemotePage(devaim, 'Rate limit').attachments?.map(({ id, content }) => [id, content.toString('base64')]),
        pages: await listPages(devaim),
      },
      { sent: [['att-1', WIDE_PNG]], pages: ['Spec: weekly reminders', 'Rights', 'Rate limit'] },
    );
  });

  it('puts back the image that the agent drew again, once the user discards the changes', async () => {
    const devaim = await launchWithPages((session) =>
      changeRemotePage(session, 'Rate limit', { storage: `<p>${LIMIT_TEXT}</p>${FLOW_IMAGE}`, attachments: [FLOW] }),
    );
    await findPage(devaim, 'Rate limit').click();
    writeImage(devaim, 'Rate limit', 'flow.png', WIDE_PNG);
    await findPage(devaim, 'Rate limit', 'Changed').waitFor({ timeout: SHORT_TIMEOUT_MS });
    await answerNextConfirmation(devaim.app, true);

    await findButton(devaim, 'Discard local changes').click();
    await findPanel(devaim).getByText('Synced just now').waitFor();
    await waitUntil(async () => (await readImageWidth(findReader(devaim).getByRole('img', { name: 'The flow' }))) === 1);

    assert.deepEqual(await listPages(devaim), ['Spec: weekly reminders', 'Rights', 'Rate limit']);
  });

  it('names the image that a push cannot send, before it asks anything', async () => {
    const devaim = await launchWithPages();
    await findPage(devaim, 'Rate limit').click();
    writePage(devaim, 'Rate limit', '# Rate limit\n\n![The flow](../../flow.png)\n');
    await findPage(devaim, 'Rate limit', 'Changed').waitFor({ timeout: SHORT_TIMEOUT_MS });
    await answerNextConfirmation(devaim.app, true);

    await findButton(devaim, 'Push to Confluence').click();
    await findPanel(devaim).getByRole('alert').filter({ hasText: '../../flow.png' }).waitFor();

    assert.deepEqual(
      { questions: await listShownConfirmations(devaim.app), version: readRemotePage(devaim, 'Rate limit').version },
      { questions: [], version: 1 },
    );
  });

  it('keeps a page with local changes that left Confluence, until the user discards them', async () => {
    const devaim = await launchWithPages();
    await findPage(devaim, 'Rights').click();
    writePage(devaim, 'Rights', '# Rights\n\nTeam leads and their deputies.\n');
    await findPage(devaim, 'Rights', 'Changed').waitFor();
    changeRemotePage(devaim, 'Spec: weekly reminders', { children: ['102'] });

    await findButton(devaim, 'Sync now').click();
    await findPage(devaim, 'Rights', 'Left').waitFor({ timeout: SHORT_TIMEOUT_MS });
    const onceLeft = {
      pages: await listPages(devaim),
      canPush: await findButton(devaim, 'Push to Confluence').isEnabled(),
      hasText: await findReader(devaim).getByText('Team leads and their deputies.').isVisible(),
      isSaid: await findPanel(devaim).getByText('Copy the text that you want to keep, then discard your local changes.').isVisible(),
    };
    await answerNextConfirmation(devaim.app, true);
    await findButton(devaim, 'Discard local changes').click();
    await findPanel(devaim).getByText('Choose another one.').waitFor({ timeout: SHORT_TIMEOUT_MS });

    assert.deepEqual(
      {
        onceLeft,
        details: (await listShownConfirmations(devaim.app)).map(({ detail }) => detail),
        pages: await listPages(devaim),
        isCopyLeft: fs.existsSync(findPagePath(devaim, 'Rights')),
        isTitleFocused: await waitForFocus(findPanel(devaim).getByRole('heading', { name: 'Confluence pages' })),
      },
      {
        onceLeft: { pages: ['Spec: weekly reminders', 'Rate limit', 'Rights Left'], canPush: false, hasText: true, isSaid: true },
        details: [
          'The page is no longer under the linked Confluence page, so the next sync deletes its copy. Your changes and the agent changes are lost.',
        ],
        pages: ['Spec: weekly reminders', 'Rate limit'],
        isCopyLeft: false,
        isTitleFocused: true,
      },
    );
  });

  it('keeps the text on screen when its page leaves Confluence while the user edits it, then lists the page again', async () => {
    const devaim = await launchWithPages();
    await editPage(devaim, 'Rate limit');
    changeRemotePage(devaim, 'Spec: weekly reminders', { children: ['101'] });
    await typeAfter(devaim, LIMIT_TEXT, ' Five a week.');

    await findButton(devaim, 'Sync now').click();
    const warning = findPanel(devaim).getByRole('status').filter({ hasText: 'the next sync lists it again' });
    await warning.waitFor({ timeout: SHORT_TIMEOUT_MS });
    const onceLeft = { pages: await listPages(devaim), hasText: (await findText(devaim).innerText()).includes('Five a week.') };
    await wait(SETTLE_MS);
    await findButton(devaim, 'Sync now').click();
    await findPage(devaim, 'Rate limit', 'Left').waitFor({ timeout: SHORT_TIMEOUT_MS });

    assert.deepEqual(
      {
        onceLeft,
        pages: await listPages(devaim),
        hasText: (await findText(devaim).innerText()).includes('Five a week.'),
        isSaved: readPage(devaim, 'Rate limit').includes('Five a week.'),
        isWarningShown: await warning.isVisible(),
      },
      {
        onceLeft: { pages: ['Spec: weekly reminders', 'Rights'], hasText: true },
        pages: ['Spec: weekly reminders', 'Rights', 'Rate limit Left'],
        hasText: true,
        isSaved: true,
        isWarningShown: false,
      },
    );
  });

  it('says that the page on screen left Confluence, until the user chooses another one', async () => {
    const devaim = await launchWithPages();
    await findPage(devaim, 'Rights').click();
    await findReader(devaim).getByText('Ask Legal.').waitFor();
    changeRemotePage(devaim, 'Spec: weekly reminders', { children: ['102'] });

    await findButton(devaim, 'Sync now').click();
    const news = findPanel(devaim).getByText('This page is no longer under the linked Confluence page. Choose another one.');
    await news.waitFor({ timeout: SHORT_TIMEOUT_MS });
    const pages = await listPages(devaim);
    await findPage(devaim, 'Rate limit').click();
    await findReader(devaim).getByText(LIMIT_TEXT).waitFor();

    assert.deepEqual({ pages, isNewsLeft: await news.isVisible() }, { pages: ['Spec: weekly reminders', 'Rate limit'], isNewsLeft: false });
  });

  it('links another page while the first one cannot be copied', async () => {
    const devaim = await launchWithPages((session) => session.services.confluencePages.delete('100'), { isCopied: false });
    const panel = findPanel(devaim);
    await panel.getByText(/^Sync failed: Confluence answered 404/).waitFor();

    await panel.getByRole('textbox', { name: 'Confluence page URL' }).fill(buildPageUrl(devaim, '101'), { timeout: SHORT_TIMEOUT_MS });
    await findButton(devaim, 'Link page').click();
    await findReader(devaim).getByText('Ask Legal.').waitFor();

    assert.deepEqual(await listPages(devaim), ['Rights']);
  });
});

// A DRI project linked to the root page. changePages can change what Confluence holds first.
// awaitedPage is one whose copy the window must have before the test goes on.
async function launchWithPages(
  changePages: (devaim: DevaimSession) => void = () => {},
  { isCopied = true, awaitedPage }: { isCopied?: boolean; awaitedPage?: PageTitle } = {},
): Promise<DevaimSession> {
  const devaim = await launchDevaim();
  after(() => devaim.close());
  changePages(devaim);
  await startNewProject(devaim);
  const createProject = () =>
    createProjectFromAssignedIssue(devaim, {
      issueTitle: DRI_ISSUE.title,
      typeLabel: 'domain.projectTypes.dri.label',
      confluencePageUrl: buildPageUrl(devaim, '100'),
    });
  if (awaitedPage) await waitForDevaimFile(devaim.page, `confluence/pages/${PAGE_IDS[awaitedPage]}.md`, createProject);
  else await createProject();
  if (isCopied) await findReader(devaim).waitFor();
  return devaim;
}

function buildPageUrl({ services }: DevaimSession, pageId: string): string {
  return `${services.confluenceUrl}/wiki/spaces/P/pages/${pageId}/Page`;
}

function buildLongStorage(word: string, count: number): string {
  return Array.from({ length: count }, (_, index) => `<p>${word} ${index}</p>`).join('');
}

function changeRemotePage(devaim: DevaimSession, title: PageTitle, changes: Partial<FakeConfluencePage>): void {
  devaim.services.confluencePages.set(PAGE_IDS[title], { ...readRemotePage(devaim, title), ...changes });
}

function readRemotePage({ services }: DevaimSession, title: PageTitle): FakeConfluencePage {
  const page = services.confluencePages.get(PAGE_IDS[title]);
  assert.ok(page);
  return page;
}

function findCopyPath(devaim: DevaimSession, relativePath: string): string {
  return path.join(devaim.fetchProject(DRI_ISSUE.number).worktreePath, '.devaim', 'confluence', relativePath);
}

function findPagePath(devaim: DevaimSession, title: PageTitle): string {
  return findCopyPath(devaim, `pages/${PAGE_IDS[title]}.md`);
}

function readPage(devaim: DevaimSession, title: PageTitle): string {
  return fs.readFileSync(findPagePath(devaim, title), 'utf8');
}

function writePage(devaim: DevaimSession, title: PageTitle, markdown: string): void {
  fs.writeFileSync(findPagePath(devaim, title), markdown);
}

function writeImage(devaim: DevaimSession, title: PageTitle, fileName: string, content: string): void {
  fs.writeFileSync(findCopyPath(devaim, `media/${PAGE_IDS[title]}/${fileName}`), Buffer.from(content, 'base64'));
}

function waitForSave(devaim: DevaimSession, title: PageTitle, words: string): Promise<void> {
  return waitUntil(() => readPage(devaim, title).includes(words));
}

function findPanel({ page }: DevaimSession): Locator {
  return page.getByRole('tabpanel', { name: 'Dashboard' });
}

function findList(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('navigation', { name: 'Confluence pages' });
}

// The button of a page in the list, with the state that shows next to its title.
function findPage(devaim: DevaimSession, title: PageTitle, state?: 'Changed' | 'Conflict' | 'Left'): Locator {
  return findList(devaim).getByRole('button', { name: state ? `${title} ${state}` : title });
}

function findButton(devaim: DevaimSession, name: string): Locator {
  return findPanel(devaim).getByRole('button', { name, exact: true });
}

function findReader(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('article');
}

// The editor draws a second text box, hidden, after its own.
function findText(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('textbox').first();
}

async function editPage(devaim: DevaimSession, title: PageTitle): Promise<void> {
  await findPage(devaim, title).click();
  await findReader(devaim).getByRole('heading', { name: title }).waitFor();
  await findButton(devaim, 'Edit').click();
  await findPanel(devaim).getByText('Saved', { exact: true }).waitFor();
}

// The line can wrap in the narrow editor, where the End key would stop before its end.
async function typeAfter(devaim: DevaimSession, line: string, typed: string): Promise<void> {
  await findText(devaim).getByText(line, { exact: true }).selectText();
  await devaim.page.keyboard.press('ArrowRight');
  await devaim.page.keyboard.type(typed);
}

function pasteImage(devaim: DevaimSession): Promise<void> {
  return findText(devaim).evaluate((text, content) => {
    const clipboardData = new DataTransfer();
    const bytes = Uint8Array.from(atob(content), (character) => character.charCodeAt(0));
    clipboardData.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    text.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, SMALL_PNG);
}

async function listPages(devaim: DevaimSession): Promise<string[]> {
  return listTexts(findList(devaim).getByRole('button'));
}

function listCurrentPages(devaim: DevaimSession): Promise<string[]> {
  return listTexts(findList(devaim).getByRole('button').and(devaim.page.locator('[aria-current="page"]')));
}

async function listTexts(elements: Locator): Promise<string[]> {
  const texts = await elements.allInnerTexts();
  return texts.map((text) => text.replace(/\s+/g, ' '));
}

function readTop(element: Locator): Promise<number> {
  return element.evaluate((node) => node.getBoundingClientRect().top);
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
