import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { FakeConfluencePage } from '#test-support/fake-services.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { answerMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { waitUntil } from './support/wait-until.ts';

const DRI_ISSUE = { number: 102, title: 'Weekly reminders by team lead' };
// The pages of Confluence, by the title that the list shows: the first one is the root.
const PAGE_IDS = { 'Spec: weekly reminders': '100', Rights: '101', 'Rate limit': '102' } as const;
const LIMIT_TEXT = 'To define. See the mockups.';
const NEWER_VERSION = 'Confluence has a newer version of this page.';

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
});

// A DRI project linked to the root page.
async function launchWithPages(): Promise<DevaimSession> {
  const devaim = await launchDevaim();
  after(() => devaim.close());
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, {
    issueTitle: DRI_ISSUE.title,
    typeLabel: 'domain.projectTypes.dri.label',
    confluencePageUrl: buildPageUrl(devaim, '100'),
  });
  await findReader(devaim).waitFor();
  return devaim;
}

function buildPageUrl({ services }: DevaimSession, pageId: string): string {
  return `${services.confluenceUrl}/wiki/spaces/P/pages/${pageId}/Page`;
}

function changeRemotePage({ services }: DevaimSession, title: PageTitle, changes: Partial<FakeConfluencePage>): void {
  const page = services.confluencePages.get(PAGE_IDS[title]);
  assert.ok(page);
  services.confluencePages.set(PAGE_IDS[title], { ...page, ...changes });
}

function findPagePath(devaim: DevaimSession, title: PageTitle): string {
  return path.join(devaim.fetchProject(DRI_ISSUE.number).worktreePath, '.devaim', 'confluence', 'pages', `${PAGE_IDS[title]}.md`);
}

function readPage(devaim: DevaimSession, title: PageTitle): string {
  return fs.readFileSync(findPagePath(devaim, title), 'utf8');
}

function writePage(devaim: DevaimSession, title: PageTitle, markdown: string): void {
  fs.writeFileSync(findPagePath(devaim, title), markdown);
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
function findPage(devaim: DevaimSession, title: PageTitle, state?: 'Changed' | 'Conflict'): Locator {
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
