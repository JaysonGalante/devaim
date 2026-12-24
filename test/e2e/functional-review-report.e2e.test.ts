import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';

const FEATURE_ISSUE = { number: 103, title: 'Bulk archive of board cards' };
const TRELLO_CARD = { url: 'https://trello.com/c/Rem1', title: 'Weekly reminders by team lead' };
const SCREENSHOT_PATH = 'functional-review/bulk-archive.png';
const SCREENSHOT = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGOwbvqGFTEMpAQAxA9RkQE5O6UAAAAASUVORK5CYII=',
  'base64',
);
const COMMENT_URL = 'https://github.com/acme/demo/issues/103#issuecomment-1000001';
const REMOTE_SCREENSHOT_PATH = `reviews/103/${crypto.createHash('sha256').update(SCREENSHOT).digest('hex').slice(0, 12)}-bulk-archive.png`;
const REPORT = [
  '# Functional review of #103',
  '',
  'Bulk archive works for the admins.',
  '',
  `![The bulk archive button](${SCREENSHOT_PATH})`,
  '',
  '## Findings',
  '',
  'The button is too small on a phone.',
  '',
].join('\n');

describe('functional review report', () => {
  it('shows the report as Markdown, with its screenshot', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);

    await openFunctionalReviewReport(devaim);

    const report = findReviewViewer(devaim).getByRole('article');
    await report.getByRole('heading', { name: 'Functional review of #103', level: 1 }).waitFor();
    const screenshotWidth = await report
      .getByRole('img', { name: 'The bulk archive button' })
      .evaluate(async (image: HTMLImageElement) => (await image.decode(), image.naturalWidth));
    assert.equal(screenshotWidth, 8);
  });

  it('lets the keyboard reach the report, so that it can scroll it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    await findReviewViewer(devaim).getByRole('button', { name: 'Publish on the issue' }).focus();

    await devaim.page.keyboard.press('Tab');

    const focusedRegion = await devaim.page.evaluate(() =>
      document.activeElement?.getAttribute('role') === 'region' ? document.activeElement.getAttribute('aria-label') : null,
    );
    assert.equal(focusedRegion, 'Functional review report');
  });

  it('saves a line changed in the editor to the report file, and Preview shows it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
    await viewer.getByRole('textbox').getByText('The button is too small on a phone.').click();
    await devaim.page.keyboard.press('End');
    await devaim.page.keyboard.type(' It needs 44 pixels.');

    await viewer.getByRole('button', { name: 'Preview', exact: true }).click();

    await viewer.getByRole('article').getByText('The button is too small on a phone. It needs 44 pixels.').waitFor();
    assert.equal(readReport(devaim, FEATURE_ISSUE.title), REPORT.replace('on a phone.', 'on a phone. It needs 44 pixels.'));
  });

  it('saves an image pasted in the editor next to the report, and Preview shows it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = viewer.getByRole('textbox');
    await editor.getByText('The button is too small on a phone.').click();
    await devaim.page.keyboard.press('End');

    await editor.evaluate(
      (element, bytes) => {
        const clipboard = new DataTransfer();
        clipboard.items.add(new File([new Uint8Array(bytes)], 'Pasted image.png', { type: 'image/png' }));
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
      },
      [...SCREENSHOT],
    );
    await editor.locator('img[src$="/functional-review/Pasted-image.png"]').waitFor();
    await viewer.getByRole('button', { name: 'Preview', exact: true }).click();

    const pastedWidth = await viewer
      .getByRole('article')
      .locator('img[src$="/functional-review/Pasted-image.png"]')
      .evaluate(async (image: HTMLImageElement) => (await image.decode(), image.naturalWidth));
    assert.equal(pastedWidth, 8);
    assert.match(readReport(devaim, FEATURE_ISSUE.title), /!\[[^\]]*\]\(functional-review\/Pasted-image\.png\)/);
  });

  it('keeps the focus on the toggle when it switches to the editor and back', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Edit', exact: true }).focus();

    await devaim.page.keyboard.press('Enter');
    await viewer.getByRole('textbox').waitFor();
    const labelInEditor = await readFocusedText(devaim);
    await devaim.page.keyboard.press('Enter');
    await viewer.getByRole('textbox').waitFor({ state: 'detached' });

    assert.deepEqual([labelInEditor, await readFocusedText(devaim)], ['Preview', 'Edit']);
  });

  it('asks for a confirmation that names the issue and the branch, and posts nothing on Cancel', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    await findReviewViewer(devaim).getByRole('button', { name: 'Publish on the issue' }).click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Publish the report on acme/demo#103?' });
    const dialogTexts = await dialog.locator('p').allTextContents();

    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await devaim.page
      .getByRole('dialog', { name: 'Publish the report on acme/demo#103?', includeHidden: true })
      .waitFor({ state: 'detached' });
    assert.deepEqual(dialogTexts, [
      'devaim posts the report as a comment on acme/demo#103.',
      'The screenshot of the report goes to the branch devaim-reviews of acme/demo, so that GitHub shows it.',
      'Everyone who can see the issue can read the comment.',
      'The screenshots stay on that branch, readable by anyone who can read the repository, even if the comment is edited or deleted.',
    ]);
    assert.deepEqual(devaim.listRecordedGhCalls(), []);
  });

  it('uploads the screenshot, comments on the issue, then shows the link and Update the comment', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Publish on the issue' }).click();

    await devaim.page.getByRole('dialog').getByRole('button', { name: 'Publish on the issue' }).click();

    await viewer.getByRole('button', { name: 'Update the comment' }).waitFor();
    const calls = devaim.listRecordedGhCalls();
    assert.deepEqual(
      calls.map(({ args }) => args.slice(0, 4)),
      [
        ['api', '-X', 'POST', 'repos/acme/demo/git/refs'],
        ['api', '-X', 'PUT', `repos/acme/demo/contents/${REMOTE_SCREENSHOT_PATH}`],
        ['issue', 'comment', '103', '--repo'],
      ],
    );
    assert.equal(
      calls[2]?.body,
      REPORT.replace(SCREENSHOT_PATH, `https://github.com/acme/demo/blob/devaim-reviews/${REMOTE_SCREENSHOT_PATH}?raw=true`),
    );
    assert.equal(await viewer.getByRole('link', { name: 'Open the comment on GitHub' }).getAttribute('href'), COMMENT_URL);
  });

  it('marks Publish busy and Edit disabled while it publishes, and keeps the focus on Publish', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_GH_COMMENT_DELAY: '2' } });
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Publish on the issue' }).click();

    await devaim.page.getByRole('dialog').getByRole('button', { name: 'Publish on the issue' }).click();

    const publishButton = viewer.getByRole('button', { name: 'Publishing…' });
    await publishButton.waitFor();
    const state = {
      publish: await publishButton.evaluate((button) => [button.getAttribute('aria-busy'), button.getAttribute('aria-disabled')]),
      edit: await viewer.getByRole('button', { name: 'Edit', exact: true }).getAttribute('aria-disabled'),
      isPublishFocused: await publishButton.evaluate((button) => button === document.activeElement),
    };
    assert.deepEqual(state, { publish: ['true', 'true'], edit: 'true', isPublishFocused: true });
    await viewer.getByRole('button', { name: 'Update the comment' }).waitFor();
  });

  it('keeps the link to the published comment and Update the comment after a restart', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    await publishReport(devaim);

    await devaim.restart();

    await findSidebarProject(devaim, FEATURE_ISSUE.title).click();
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Update the comment' }).waitFor();
    assert.equal(await viewer.getByRole('link', { name: 'Open the comment on GitHub' }).getAttribute('href'), COMMENT_URL);
  });

  it('says when the published comment was deleted on GitHub, and offers to publish again', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    await publishReport(devaim);
    await devaim.app.evaluate(() => {
      process.env.DEVAIM_FAKE_GH_DELETED_COMMENT = '1';
    });
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Update the comment' }).click();

    await devaim.page.getByRole('dialog').getByRole('button', { name: 'Update the comment' }).click();

    await viewer
      .getByRole('alert')
      .filter({ hasText: 'The comment on acme/demo#103 no longer exists. Publish again to post a new one.' })
      .waitFor();
    await viewer.getByRole('button', { name: 'Publish on the issue' }).waitFor();
    assert.equal(await viewer.getByRole('link', { name: 'Open the comment on GitHub' }).count(), 0);
  });

  it('publishes nothing while the agent version waits for a choice in the editor', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
    await viewer.getByRole('textbox').getByText('The button is too small on a phone.').click();
    await devaim.page.keyboard.press('End');
    await devaim.page.keyboard.type(' Mine.');
    const agentReport = `${REPORT}\nThe agent adds a line.\n`;
    writeReportText(devaim, FEATURE_ISSUE.title, agentReport);
    await viewer.getByText('The agent changed this file while you were editing it.', { exact: true }).waitFor();

    await viewer.getByRole('button', { name: 'Publish on the issue' }).click();

    await viewer
      .getByRole('alert')
      .filter({ hasText: 'The agent changed this file while you were editing it. Load the agent version or keep yours first.' })
      .waitFor();
    assert.equal(await devaim.page.getByRole('dialog').count(), 0);
    assert.equal(readReport(devaim, FEATURE_ISSUE.title), agentReport);
  });

  it('publishes nothing when the editor cannot save the report', async () => {
    const devaim = await launchDevaim();
    const readOnlyPaths: string[] = [];
    after(async () => {
      for (const readOnlyPath of readOnlyPaths) fs.chmodSync(readOnlyPath, 0o755);
      await devaim.close();
    });
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
    await viewer.getByRole('textbox').getByText('The button is too small on a phone.').click();
    await devaim.page.keyboard.press('End');
    await devaim.page.keyboard.type(' Unsaved.');
    const reviewsPath = findReviewsPath(devaim, FEATURE_ISSUE.title);
    fs.chmodSync(reviewsPath, 0o555);
    readOnlyPaths.push(reviewsPath);

    await viewer.getByRole('button', { name: 'Publish on the issue' }).click();

    await viewer
      .getByRole('alert')
      .filter({ hasText: /^Not saved: / })
      .waitFor();
    assert.equal(await devaim.page.getByRole('dialog').count(), 0);
    assert.equal(await viewer.getByRole('textbox').count(), 1);
  });

  it('says that there is no report yet, then shows it as soon as the agent writes it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByText('No report yet. Run the review first.', { exact: true }).waitFor();
    const areAvailableAtFirst = await Promise.all(
      ['Edit', 'Publish on the issue'].map((name) => viewer.getByRole('button', { name, exact: true }).isEnabled()),
    );

    writeReport(devaim, FEATURE_ISSUE.title);

    await viewer.getByRole('heading', { name: 'Functional review of #103', level: 1 }).waitFor();
    assert.deepEqual(areAvailableAtFirst, [false, false]);
    await viewer.getByRole('button', { name: 'Edit', exact: true }).click({ trial: true });
    await viewer.getByRole('button', { name: 'Publish on the issue' }).click({ trial: true });
  });

  it('offers no Publish for a project made from a Trello card', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectFromTrelloCard(devaim);
    writeReport(devaim, TRELLO_CARD.title);

    await openFunctionalReviewReport(devaim);

    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('heading', { name: 'Functional review of #103', level: 1 }).waitFor();
    await viewer.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    assert.equal(await viewer.getByRole('button', { name: /^(Publish on the issue|Update the comment)$/ }).count(), 0);
  });
});

async function createFeatureProjectWithReport(devaim: DevaimSession): Promise<void> {
  await createFeatureProject(devaim);
  writeReport(devaim, FEATURE_ISSUE.title);
}

async function createFeatureProject(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE.title, typeLabel: 'domain.projectTypes.feature.label' });
}

async function createFeatureProjectFromTrelloCard(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  const dialog = devaim.page.getByRole('dialog');
  await dialog.getByLabel('GitHub issue or Trello card').fill(TRELLO_CARD.url);
  await dialog.getByRole('button', { name: 'Fetch' }).click();
  await dialog.getByRole('heading', { name: TRELLO_CARD.title }).waitFor();
  await dialog.getByText('Feature implementation', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await dialog.waitFor({ state: 'detached' });
}

async function publishReport(devaim: DevaimSession): Promise<void> {
  const viewer = findReviewViewer(devaim);
  await viewer.getByRole('button', { name: 'Publish on the issue' }).click();
  await devaim.page.getByRole('dialog').getByRole('button', { name: 'Publish on the issue' }).click();
  await viewer.getByRole('button', { name: 'Update the comment' }).waitFor();
}

function findReviewViewer({ page }: DevaimSession) {
  return page.getByRole('region', { name: 'Review output' });
}

function writeReport(devaim: DevaimSession, projectTitle: string): void {
  const reviewsPath = findReviewsPath(devaim, projectTitle);
  fs.mkdirSync(path.join(reviewsPath, path.dirname(SCREENSHOT_PATH)), { recursive: true });
  fs.writeFileSync(path.join(reviewsPath, SCREENSHOT_PATH), SCREENSHOT);
  fs.writeFileSync(path.join(reviewsPath, 'functional-review.md'), REPORT);
}

function writeReportText(devaim: DevaimSession, projectTitle: string, report: string): void {
  fs.writeFileSync(path.join(findReviewsPath(devaim, projectTitle), 'functional-review.md'), report);
}

function readReport(devaim: DevaimSession, projectTitle: string): string {
  return fs.readFileSync(path.join(findReviewsPath(devaim, projectTitle), 'functional-review.md'), 'utf8');
}

function findReviewsPath(devaim: DevaimSession, projectTitle: string): string {
  return path.join(devaim.fetchProjectByTitle(projectTitle).worktreePath, '.devaim', 'reviews');
}

function readFocusedText({ page }: DevaimSession): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.textContent ?? null);
}

async function openFunctionalReviewReport({ page }: DevaimSession): Promise<void> {
  await page.getByRole('tab', { name: 'Review' }).click();
  await page
    .getByRole('region', { name: /^Reviews/ })
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Functional review' }) })
    .getByRole('button', { name: 'Report', exact: true })
    .click();
}
