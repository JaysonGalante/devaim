import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { type DevaimSession, answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { waitUntil } from './support/wait-until.ts';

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
// Findings that take several screens.
const LONG_REPORT = `# Functional review of #103\n\n${Array.from({ length: 80 }, (_, index) => `## Finding ${index}\n\nFinding ${index}.\n`).join('\n')}`;
// Less than the height of a finding.
const NEAR_TOP_PX = 50;
// More than the pause before a save.
const SAVE_SETTLES_MS = 1500;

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
      .locator('img[src*="/functional-review/Pasted-image.png"]')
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

  it('says why the report cannot be read', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await devaim.page.getByRole('tab', { name: 'Review' }).click();
    await answerMainProcessCalls(devaim.app, 'readDevaimFile', [{ error: 'EACCES: permission denied' }]);

    await openFunctionalReviewReport(devaim);

    await findReviewViewer(devaim).getByRole('alert').filter({ hasText: 'EACCES: permission denied' }).waitFor();
  });

  it('keeps the selected text and the focus of the report when the agent writes the end of it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);
    writeReportText(devaim, FEATURE_ISSUE.title, `${LONG_REPORT}\n[The run](https://example.com/run)\n`);
    await openFunctionalReviewReport(devaim);
    const report = findReviewViewer(devaim).getByRole('article');
    await report.getByRole('link', { name: 'The run' }).focus();
    await report.getByText('Finding 3.', { exact: true }).selectText();

    writeReportText(devaim, FEATURE_ISSUE.title, `${LONG_REPORT}\n[The run](https://example.com/run)\n\nThe agent adds a line.\n`);
    await report.getByText('The agent adds a line.', { exact: true }).waitFor();

    const kept = await devaim.page.evaluate(() => [String(document.getSelection()).trim(), document.querySelector(':focus')?.textContent]);
    assert.deepEqual(kept, ['Finding 3.', 'The run']);
  });

  it('stays in the editor on Preview while the agent version waits for a choice, and replaces nothing', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const agentReport = await openReportWithQuestion(devaim);
    const viewer = findReviewViewer(devaim);

    await viewer.getByRole('button', { name: 'Preview', exact: true }).click();
    const hint = viewer.getByRole('alert').filter({ hasText: 'Load the agent version or keep yours first.' });
    await hint.waitFor();
    const reportWhileAsked = readReport(devaim, FEATURE_ISSUE.title);
    await viewer.getByRole('button', { name: 'Keep my version' }).click();
    await hint.waitFor({ state: 'hidden' });
    await viewer.getByRole('button', { name: 'Preview', exact: true }).click();

    await viewer.getByRole('article').getByText('The button is too small on a phone. Mine.').waitFor();
    assert.equal(reportWhileAsked, agentReport);
    assert.equal(readReport(devaim, FEATURE_ISSUE.title), REPORT.replace('on a phone.', 'on a phone. Mine.'));
  });

  it('opens the report again in the editor, with the same question, after another report took its place', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const agentReport = await openReportWithQuestion(devaim);

    await openReport(devaim, 'Accessibility check');
    await findReviewViewer(devaim).getByText('Accessibility check report', { exact: true }).waitFor();
    await openFunctionalReviewReport(devaim);

    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Load the agent version' }).waitFor();
    await viewer.getByRole('textbox').getByText('The button is too small on a phone. Mine.').waitFor();
    const reportOnceOpen = readReport(devaim, FEATURE_ISSUE.title);
    await takeReportBack(devaim);
    assert.deepEqual([reportOnceOpen, readReport(devaim, FEATURE_ISSUE.title)], [agentReport, REPORT]);
  });

  it('stays in the editor on Preview when the save fails, and shows the report once it is saved', async () => {
    const devaim = await launchDevaim();
    const readOnlyPaths: string[] = [];
    after(async () => {
      for (const readOnlyPath of readOnlyPaths) fs.chmodSync(readOnlyPath, 0o755);
      await devaim.close();
    });
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    await typeInReport(devaim, ' Mine.');
    const reviewsPath = findReviewsPath(devaim, FEATURE_ISSUE.title);
    fs.chmodSync(reviewsPath, 0o555);
    readOnlyPaths.push(reviewsPath);
    const viewer = findReviewViewer(devaim);

    await viewer.getByRole('button', { name: 'Preview', exact: true }).click();
    await viewer
      .getByRole('alert')
      .filter({ hasText: /^Not saved: / })
      .waitFor();
    fs.chmodSync(reviewsPath, 0o755);
    await viewer.getByRole('button', { name: 'Preview', exact: true }).click();

    await viewer.getByRole('article').getByText('The button is too small on a phone. Mine.').waitFor();
    assert.equal(readReport(devaim, FEATURE_ISSUE.title), REPORT.replace('on a phone.', 'on a phone. Mine.'));
  });

  it('opens one dialog on a double click on Publish', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);

    await findReviewViewer(devaim)
      .getByRole('button', { name: 'Publish on the issue' })
      .evaluate((button: HTMLElement) => {
        button.click();
        button.click();
      });
    const dialogs = devaim.page.getByRole('dialog', { includeHidden: true });
    await dialogs.first().waitFor();
    // The window hears of a change after both clicks: a second dialog would be there by then.
    writeReportText(devaim, FEATURE_ISSUE.title, '# Another report\n');
    await findReviewViewer(devaim).getByText('Another report').waitFor({ state: 'attached' });

    assert.equal(await dialogs.count(), 1);
  });

  it('says in the dialog what the report holds now, when the agent writes it meanwhile', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    writeReportText(devaim, FEATURE_ISSUE.title, '# Report\n\nNo screenshot yet.\n');
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByText('No screenshot yet.', { exact: true }).waitFor();
    await viewer.getByRole('button', { name: 'Publish on the issue' }).click();
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByText('Everyone who can see the issue can read the comment.').waitFor();
    const linesAtFirst = await dialog.locator('p').count();

    writeReportText(devaim, FEATURE_ISSUE.title, REPORT);

    await dialog.getByText('The screenshot of the report goes to the branch devaim-reviews of acme/demo').waitFor();
    assert.equal(linesAtFirst, 2);
  });

  it('goes on saying that it publishes when the report opens again, and posts one comment', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_GH_COMMENT_DELAY: '3' } });
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    await confirmPublication(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Publishing…' }).waitFor();

    await openReport(devaim, 'Accessibility check');
    await openFunctionalReviewReport(devaim);
    await viewer.getByRole('button', { name: 'Publishing…' }).click({ force: true });

    await viewer.getByRole('button', { name: 'Update the comment' }).waitFor();
    assert.equal(await devaim.page.getByRole('dialog').count(), 0);
    assert.equal(devaim.listRecordedGhCalls().filter(({ args }) => args[0] === 'issue').length, 1);
  });

  it('says why the publication failed while another report showed', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_GH_NO_ACCESS: '1' } });
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    await confirmPublication(devaim);
    await openReport(devaim, 'Accessibility check');

    await openFunctionalReviewReport(devaim);

    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('alert').filter({ hasText: 'Your GitHub account cannot write to acme/demo.' }).waitFor();
    await viewer.getByRole('button', { name: 'Publish on the issue' }).waitFor();
  });

  it('keeps the text of the user and the question when the project moves, in the new place only', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const agentReport = await openReportWithQuestion(devaim);
    await answerNextConfirmation(devaim.app, false);
    await devaim.page.getByRole('main').getByRole('button', { name: 'Move', exact: true }).click();
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByLabel('Branch', { exact: true }).fill('dev-103-moved');
    await dialog.getByRole('button', { name: 'Move project', exact: true }).click();
    await devaim.page.getByRole('region', { name: FEATURE_ISSUE.title }).getByText('dev-103-moved', { exact: true }).waitFor();

    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('textbox').getByText('The button is too small on a phone. Mine.').waitFor();
    const reportOnceMoved = readReport(devaim, FEATURE_ISSUE.title);
    await takeReportBack(devaim);

    assert.deepEqual([reportOnceMoved, readReport(devaim, FEATURE_ISSUE.title)], [agentReport, REPORT]);
  });

  it('reads the report again each time its tab shows', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithReport(devaim);
    await openFunctionalReviewReport(devaim);
    await findReviewViewer(devaim).getByRole('heading', { name: 'Findings' }).waitFor();
    await devaim.page.getByRole('tab', { name: 'Changes' }).click();
    await answerMainProcessCalls(devaim.app, 'readDevaimFile', [{ error: 'EACCES: permission denied' }]);

    await devaim.page.getByRole('tab', { name: 'Review' }).click();

    await findReviewViewer(devaim).getByRole('alert').filter({ hasText: 'EACCES: permission denied' }).waitFor();
  });

  it('keeps the place in the report from Preview to Edit and back', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);
    writeReportText(devaim, FEATURE_ISSUE.title, LONG_REPORT);
    await openFunctionalReviewReport(devaim);
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('heading', { name: 'Finding 40', exact: true }).evaluate((heading) => {
      heading.scrollIntoView({ block: 'start' });
    });

    await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
    await viewer.getByRole('textbox').getByRole('heading', { name: 'Finding 40', exact: true }).waitFor();
    const isKeptInEditor = await waitUntilNearTop(viewer.getByRole('textbox').getByRole('heading', { name: 'Finding 40', exact: true }));
    // As the keyboard does when it reaches the text: the page follows the cursor.
    await viewer.getByRole('textbox').focus();
    const isKeptOnFocus = await waitUntilNearTop(viewer.getByRole('textbox').getByRole('heading', { name: 'Finding 40', exact: true }));
    await viewer.getByRole('heading', { name: 'Finding 60', exact: true }).evaluate((heading) => {
      heading.scrollIntoView({ block: 'start' });
    });
    await viewer.getByRole('button', { name: 'Preview', exact: true }).click();

    const isKeptInPreview = await waitUntilNearTop(viewer.getByRole('article').getByRole('heading', { name: 'Finding 60', exact: true }));
    assert.deepEqual(
      { isKeptInEditor, isKeptOnFocus, isKeptInPreview },
      { isKeptInEditor: true, isKeptOnFocus: true, isKeptInPreview: true },
    );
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
  await confirmPublication(devaim);
  await findReviewViewer(devaim).getByRole('button', { name: 'Update the comment' }).waitFor();
}

async function confirmPublication(devaim: DevaimSession): Promise<void> {
  await findReviewViewer(devaim).getByRole('button', { name: 'Publish on the issue' }).click();
  await devaim.page.getByRole('dialog').getByRole('button', { name: 'Publish on the issue' }).click();
}

// Opens the editor of the report, and types at the end of its last paragraph.
async function typeInReport(devaim: DevaimSession, typed: string): Promise<void> {
  const viewer = findReviewViewer(devaim);
  await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
  await viewer.getByRole('textbox').getByText('The button is too small on a phone.').click();
  await devaim.page.keyboard.press('End');
  await devaim.page.keyboard.type(typed);
}

// The user typed in the report, then the agent wrote it: returns what the agent wrote, which waits for a choice.
async function openReportWithQuestion(devaim: DevaimSession): Promise<string> {
  await createFeatureProjectWithReport(devaim);
  await openFunctionalReviewReport(devaim);
  await typeInReport(devaim, ' Mine.');
  const agentReport = `${REPORT}\nThe agent adds a line.\n`;
  writeReportText(devaim, FEATURE_ISSUE.title, agentReport);
  await findReviewViewer(devaim).getByRole('button', { name: 'Keep my version' }).waitFor();
  return agentReport;
}

// The user chooses the version of the agent, then the agent takes it back. An editor of the report that did not close would
// still hold the text of the user, and save it now.
async function takeReportBack(devaim: DevaimSession): Promise<void> {
  const viewer = findReviewViewer(devaim);
  await viewer.getByRole('button', { name: 'Load the agent version' }).click();
  writeReportText(devaim, FEATURE_ISSUE.title, REPORT);
  await viewer.getByText('The agent adds a line.').waitFor({ state: 'detached' });
  await new Promise((resolve) => setTimeout(resolve, SAVE_SETTLES_MS));
}

// Whether a heading is near the top of the page that scrolls it, once it gets there or after 10 s.
async function waitUntilNearTop(heading: Locator): Promise<boolean> {
  const isNearTop = async () => {
    const distance = await heading.evaluate((element) => {
      let page = element.parentElement;
      while (page && getComputedStyle(page).overflowY !== 'auto') page = page.parentElement;
      return element.getBoundingClientRect().top - (page?.getBoundingClientRect().top ?? Infinity);
    });
    return Math.abs(distance) < NEAR_TOP_PX;
  };
  await waitUntil(isNearTop);
  return isNearTop();
}

function findReviewViewer({ page }: DevaimSession) {
  return page.getByRole('region', { name: 'Review output' });
}

function writeReport(devaim: DevaimSession, projectTitle: string): void {
  const reviewsPath = findReviewsPath(devaim, projectTitle);
  fs.mkdirSync(path.join(reviewsPath, path.dirname(SCREENSHOT_PATH)), { recursive: true });
  fs.writeFileSync(path.join(reviewsPath, SCREENSHOT_PATH), SCREENSHOT);
  writeReportText(devaim, projectTitle, REPORT);
}

function writeReportText(devaim: DevaimSession, projectTitle: string, report: string): void {
  const reviewsPath = findReviewsPath(devaim, projectTitle);
  fs.mkdirSync(reviewsPath, { recursive: true });
  fs.writeFileSync(path.join(reviewsPath, 'functional-review.md'), report);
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

function openFunctionalReviewReport(devaim: DevaimSession): Promise<void> {
  return openReport(devaim, 'Functional review');
}

async function openReport({ page }: DevaimSession, review: string): Promise<void> {
  await page.getByRole('tab', { name: 'Review' }).click();
  await page
    .getByRole('region', { name: /^Reviews/ })
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: review }) })
    .getByRole('button', { name: 'Report', exact: true })
    .click();
}
