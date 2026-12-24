import fs from 'node:fs';
import path from 'node:path';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, createProjectFromTitle, findSidebarProject, startNewProject } from '#e2e-support/project-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const FEATURE_ISSUE = { number: 103, title: 'Bulk archive of board cards' };
const TRELLO_CARD = { url: 'https://trello.com/c/Rem1', title: 'Weekly reminders by team lead' };
const SPIKE_TITLE = 'Spike on the cache of the board stats';
const SCREENSHOT_PATH = 'functional-review/issue-tab.png';
const COMMENT_URL = 'https://github.com/acme/demo/issues/103#issuecomment-1000001';
const NEVER_POST = 'Do not post anything on GitHub or Trello: I publish the report myself from devaim.';
const SCREENSHOT_INSTRUCTION = 'Save each screenshot in .devaim/reviews/functional-review/';
const RECORD_POLL_MS = 100;
const RECORD_POLL_ATTEMPTS = 50;
const ADDED_SENTENCE = ' It needs 44 pixels.';
const REPORT = [
  '# Functional review of #103',
  '',
  '✅ Admins archive several cards at once. The three cases of the issue pass.',
  '',
  `![The Issue tab of the project](${SCREENSHOT_PATH})`,
  '',
  '## Findings',
  '',
  'The button is too small on a phone.',
  '',
].join('\n');

export const scenario: ReviewScenario = {
  issue: 48,
  title: 'Preview, edit and publish the functional review on the issue',
  setup: [
    'devaim starts on demo data. A feature project is created from the issue #103 of `acme/demo`.',
    'The review writes `.devaim/reviews/functional-review.md` as the functional review would, with one screenshot saved in `.devaim/reviews/functional-review/`.',
    'The `gh` test double records each call that writes to GitHub (`api -X POST|PUT|PATCH` and `issue comment`) with its body, and answers the comment link `…/issues/103#issuecomment-1000001`. It never reaches GitHub.',
    'The upload failure is made through the environment of the main process, which the `gh` test double reads.',
  ],
  notes: [],
  launch: {},
  accessibility: {
    label: 'the Review tab with the published report of the functional review',
    open: openPublishedReport,
    selector: '.project-workspace:not([hidden]) .review-panel',
  },
  cases: [
    {
      name: 'The report shows as Markdown, with its screenshot',
      steps:
        'Create a feature project from the issue #103. The functional review writes its report, with a screenshot. Open **Review**, then **Report** of **Functional review**.',
      expected: 'The report shows as a page: a heading, the verdict, the screenshot, then the findings. No Markdown sign is left.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE.title, typeLabel: 'domain.projectTypes.feature.label' });
        const issuePanel = devaim.page.locator('.doc-panel', { hasText: 'Admins archive several cards at once.' });
        const screenshot = await issuePanel.screenshot();
        writeReport(devaim, FEATURE_ISSUE.title, screenshot);
        await openFunctionalReviewReport(devaim);
        const report = findViewer(devaim).locator('article.markdown-body');
        await report.getByRole('heading', { name: 'Functional review of #103', level: 1 }).waitFor();
        await report.getByRole('heading', { name: 'Findings', level: 2 }).waitFor();
        const width = await report
          .getByRole('img', { name: 'The Issue tab of the project' })
          .evaluate(async (image: HTMLImageElement) => (await image.decode(), image.naturalWidth));
        if (width === 0) throw new Error('The screenshot does not show.');
        if (/[#!]\[|\]\(/.test((await report.textContent()) ?? '')) throw new Error('Raw Markdown signs are shown.');
        await capture('1-preview', findViewer(devaim));
      },
    },
    {
      name: 'Edit switches to the Markdown editor and keeps the focus on the toggle',
      steps: 'Move the focus to **Edit** and press Enter.',
      expected: 'The report opens in the Markdown editor, with its screenshot. The button now reads **Preview** and keeps the focus.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const viewer = findViewer(devaim);
        await viewer.getByRole('button', { name: 'Edit', exact: true }).focus();
        await devaim.page.keyboard.press('Enter');
        const editorImage = viewer.locator('.milkdown img').first();
        await editorImage.waitFor();
        const width = await editorImage.evaluate(async (image: HTMLImageElement) => (await image.decode(), image.naturalWidth));
        if (width === 0) throw new Error('The screenshot does not show in the editor.');
        const focusedText = await devaim.page.evaluate(() => document.activeElement?.textContent);
        if (focusedText !== 'Preview') throw new Error(`The focus is on ${focusedText}.`);
        await capture('2-editor', viewer);
      },
    },
    {
      name: 'An edit is saved to the report file, and Preview shows it',
      steps: `Click at the end of the finding, type \`${ADDED_SENTENCE.trim()}\`, then press Enter on **Preview** right away.`,
      expected: `The page shows **The button is too small on a phone.${ADDED_SENTENCE}** The report file holds the change, and the rest of it is untouched. The focus is back on **Edit**.`,
      isIssueTest: true,
      async run({ devaim }) {
        const viewer = findViewer(devaim);
        await viewer.locator('.milkdown .ProseMirror p', { hasText: 'The button is too small on a phone.' }).click();
        await devaim.page.keyboard.press('End');
        await devaim.page.keyboard.type(ADDED_SENTENCE);
        await viewer.getByRole('button', { name: 'Preview', exact: true }).focus();
        await devaim.page.keyboard.press('Enter');
        await viewer.locator('article.markdown-body').getByText(`The button is too small on a phone.${ADDED_SENTENCE}`).waitFor();
        const expectedReport = REPORT.replace('on a phone.', `on a phone.${ADDED_SENTENCE}`);
        if (readReport(devaim, FEATURE_ISSUE.title) !== expectedReport) throw new Error('The report file does not hold the edit as typed.');
        const focusedText = await devaim.page.evaluate(() => document.activeElement?.textContent);
        if (focusedText !== 'Edit') throw new Error(`The focus is on ${focusedText}.`);
      },
    },
    {
      name: 'Publish asks for a confirmation that names the issue and the branch',
      steps: 'Click **Publish on the issue**.',
      expected:
        'A dialog **Publish the report on acme/demo#103?** says that devaim posts the report as a comment on `acme/demo#103`, that the screenshot goes to the branch `devaim-reviews` of `acme/demo`, and that the screenshots stay on that branch even if the comment is edited or deleted. The focus starts on **Cancel**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await findViewer(devaim).getByRole('button', { name: 'Publish on the issue' }).click();
        const dialog = devaim.page.getByRole('dialog', { name: 'Publish the report on acme/demo#103?' });
        const texts = (await dialog.locator('p').allTextContents()).join(' | ');
        const expectedTexts = [
          'devaim posts the report as a comment on acme/demo#103.',
          'The screenshot of the report goes to the branch devaim-reviews of acme/demo, so that GitHub shows it.',
          'Everyone who can see the issue can read the comment.',
          'The screenshots stay on that branch, readable by anyone who can read the repository, even if the comment is edited or deleted.',
        ].join(' | ');
        if (texts !== expectedTexts) throw new Error(`The dialog says ${texts}.`);
        const focusedText = await devaim.page.evaluate(() => document.activeElement?.textContent);
        if (focusedText !== 'Cancel') throw new Error(`The focus starts on ${focusedText}.`);
        await capture('3-confirmation', dialog);
      },
    },
    {
      name: 'Cancel posts nothing',
      steps: 'Click **Cancel**.',
      expected: 'The dialog closes and `gh` received no call that writes to GitHub.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
        await devaim.page.locator('dialog').waitFor({ state: 'detached' });
        const callCount = devaim.listRecordedGhCalls().length;
        if (callCount > 0) throw new Error(`gh received ${callCount} writes.`);
      },
    },
    {
      name: 'Publish uploads the screenshot, then posts the report with its GitHub link',
      steps: 'Click **Publish on the issue**, then **Publish on the issue** in the dialog.',
      expected:
        '`gh` creates the `devaim-reviews` branch, uploads the screenshot to `reviews/103/` on it, then posts the comment on #103. In the comment, the screenshot links to `https://github.com/acme/demo/blob/devaim-reviews/reviews/103/…?raw=true`, and the edit is there.',
      isIssueTest: true,
      async run({ devaim }) {
        const viewer = findViewer(devaim);
        await viewer.getByRole('button', { name: 'Publish on the issue' }).click();
        await devaim.page.getByRole('dialog').getByRole('button', { name: 'Publish on the issue' }).click();
        await viewer.getByRole('button', { name: 'Update the comment' }).waitFor();
        const calls = devaim.listRecordedGhCalls();
        const commands = calls.map(({ args }) => args.slice(0, 3).join(' ')).join(' | ');
        if (commands !== 'api -X POST | api -X PUT | issue comment 103') throw new Error(`gh received ${commands}.`);
        const upload = JSON.parse(calls[1]?.body ?? '{}') as { branch?: string };
        if (upload.branch !== 'devaim-reviews') throw new Error(`The screenshot went to ${upload.branch}.`);
        const comment = calls[2]?.body ?? '';
        const imageLink =
          /!\[The Issue tab of the project\]\(https:\/\/github\.com\/acme\/demo\/blob\/devaim-reviews\/reviews\/103\/[\da-f]{12}-issue-tab\.png\?raw=true\)/;
        if (!imageLink.test(comment)) throw new Error('The comment does not link the uploaded screenshot.');
        if (!comment.includes(ADDED_SENTENCE)) throw new Error('The comment misses the edit.');
      },
    },
    {
      name: 'The tab links to the comment, and Publish becomes Update the comment',
      steps: 'Look at the report after publishing.',
      expected:
        'A line says **Last published just now.** with **Open the comment on GitHub**, which links to the comment. The button reads **Update the comment**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const viewer = findViewer(devaim);
        await viewer.getByText('Last published just now.').waitFor();
        const href = await viewer.getByRole('link', { name: 'Open the comment on GitHub' }).getAttribute('href');
        if (href !== COMMENT_URL) throw new Error(`The link goes to ${href}.`);
        await capture('4-published', viewer);
      },
    },
    {
      name: 'Update the comment edits the same comment, after a confirmation',
      steps: 'Click **Update the comment**, read the dialog, then click **Update the comment** in it.',
      expected:
        'The dialog **Update the comment on acme/demo#103?** says that devaim replaces the text of the comment. `gh` edits the comment 1000001 and posts no new comment.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const callCountBefore = devaim.listRecordedGhCalls().length;
        await findViewer(devaim).getByRole('button', { name: 'Update the comment' }).click();
        const dialog = devaim.page.getByRole('dialog', { name: 'Update the comment on acme/demo#103?' });
        await dialog.getByText('devaim replaces the text of your comment on acme/demo#103 with the report.').waitFor();
        await capture('5-update-confirmation', dialog);
        await dialog.getByRole('button', { name: 'Update the comment' }).click();
        await devaim.page.locator('dialog').waitFor({ state: 'detached' });
        await waitForRecordedCall(devaim, callCountBefore, 'PATCH');
        const commands = devaim
          .listRecordedGhCalls()
          .slice(callCountBefore)
          .map(({ args }) => args.slice(0, 4).join(' '));
        if (commands.some((command) => command.startsWith('issue comment'))) throw new Error('A new comment was posted.');
        if (commands.at(-1) !== 'api -X PATCH repos/acme/demo/issues/comments/1000001') throw new Error(`gh received ${commands}.`);
      },
    },
    {
      name: 'The published comment is kept when the report opens again',
      steps: 'Open **Report** of another review, then **Report** of **Functional review** again.',
      expected:
        'The link to the comment and **Update the comment** are back, read from `.devaim/reviews/functional-review.published.json`.',
      async run({ devaim }) {
        await devaim.page
          .locator('.review-row', { has: devaim.page.getByRole('heading', { name: 'Accessibility check' }) })
          .getByRole('button', { name: /^Report(:|$)/ })
          .click();
        await devaim.page.getByText('Accessibility check report').waitFor();
        await openFunctionalReviewReport(devaim);
        const viewer = findViewer(devaim);
        await viewer.getByRole('button', { name: 'Update the comment' }).waitFor();
        await viewer.getByRole('link', { name: 'Open the comment on GitHub' }).waitFor();
      },
    },
    {
      name: 'A failed upload shows in the tab and posts nothing',
      steps: 'Make the upload fail in the `gh` test double, then click **Update the comment** and confirm.',
      expected:
        'The tab says **Could not upload the screenshot functional-review/issue-tab.png, so nothing was posted: gh: Server Error (HTTP 502)**. `gh` edits no comment.',
      async run({ devaim, capture }) {
        await setFakeGhVariable(devaim, 'DEVAIM_FAKE_GH_FAILING_UPLOAD', '1');
        try {
          const callCountBefore = devaim.listRecordedGhCalls().length;
          const viewer = findViewer(devaim);
          await viewer.getByRole('button', { name: 'Update the comment' }).click();
          await devaim.page.getByRole('dialog').getByRole('button', { name: 'Update the comment' }).click();
          await viewer
            .getByRole('alert')
            .filter({
              hasText:
                'Could not upload the screenshot functional-review/issue-tab.png, so nothing was posted: gh: Server Error (HTTP 502)',
            })
            .waitFor();
          const newCommands = devaim
            .listRecordedGhCalls()
            .slice(callCountBefore)
            .map(({ args }) => args.slice(0, 3).join(' '));
          if (newCommands.some((command) => command === 'api -X PATCH' || command.startsWith('issue comment'))) {
            throw new Error('The comment changed although the upload failed.');
          }
          await capture('6-upload-failure', viewer);
        } finally {
          await setFakeGhVariable(devaim, 'DEVAIM_FAKE_GH_FAILING_UPLOAD', null);
        }
      },
    },
    {
      name: 'A comment deleted on GitHub is forgotten, and Publish comes back',
      steps:
        'Make the `gh` test double answer "Not Found" to the edit of the comment, as when someone deleted it on GitHub. Click **Update the comment** and confirm. Then let the `gh` test double answer again, click **Publish on the issue** and confirm.',
      expected:
        'The tab says **The comment on acme/demo#103 no longer exists. Publish again to post a new one.**, the link goes away and the button reads **Publish on the issue**. Publishing again posts a new comment and brings back **Update the comment**.',
      async run({ devaim, capture }) {
        const viewer = findViewer(devaim);
        await setFakeGhVariable(devaim, 'DEVAIM_FAKE_GH_DELETED_COMMENT', '1');
        try {
          await viewer.getByRole('button', { name: 'Update the comment' }).click();
          await devaim.page.getByRole('dialog').getByRole('button', { name: 'Update the comment' }).click();
          await viewer
            .getByRole('alert')
            .filter({ hasText: 'The comment on acme/demo#103 no longer exists. Publish again to post a new one.' })
            .waitFor();
          await viewer.getByRole('button', { name: 'Publish on the issue' }).waitFor();
          if ((await viewer.getByRole('link', { name: 'Open the comment on GitHub' }).count()) > 0)
            throw new Error('The link is still shown.');
          await capture('7-deleted-comment', viewer);
        } finally {
          await setFakeGhVariable(devaim, 'DEVAIM_FAKE_GH_DELETED_COMMENT', null);
        }
        const callCountBefore = devaim.listRecordedGhCalls().length;
        await viewer.getByRole('button', { name: 'Publish on the issue' }).click();
        await devaim.page.getByRole('dialog').getByRole('button', { name: 'Publish on the issue' }).click();
        await viewer.getByRole('button', { name: 'Update the comment' }).waitFor();
        const commands = devaim
          .listRecordedGhCalls()
          .slice(callCountBefore)
          .map(({ args }) => args.slice(0, 2).join(' '));
        if (!commands.includes('issue comment')) throw new Error('No new comment was posted.');
      },
    },
    {
      name: 'An image pasted in the editor is saved next to the report',
      steps: 'Click **Edit**, paste a PNG image at the end of the finding, then click **Preview**.',
      expected:
        'The image is saved as `.devaim/reviews/functional-review/Pasted-image.png`, the report links it with the relative path `functional-review/Pasted-image.png`, and the editor and the preview show it.',
      async run({ devaim, capture }) {
        const viewer = findViewer(devaim);
        await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
        await viewer.locator('.milkdown .ProseMirror p', { hasText: 'The button is too small on a phone.' }).click();
        await devaim.page.keyboard.press('End');
        const image = [...fs.readFileSync(findScreenshotPath(devaim, FEATURE_ISSUE.title))];
        await viewer.locator('.milkdown .ProseMirror').evaluate((editor, bytes) => {
          const clipboard = new DataTransfer();
          clipboard.items.add(new File([new Uint8Array(bytes)], 'Pasted image.png', { type: 'image/png' }));
          editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
        }, image);
        await viewer.locator('.milkdown img[src$="/functional-review/Pasted-image.png"]').waitFor();
        await capture('8-pasted-image', viewer);
        await viewer.getByRole('button', { name: 'Preview', exact: true }).click();
        const width = await viewer
          .locator('article.markdown-body img[src*="/functional-review/Pasted-image.png"]')
          .evaluate(async (pasted: HTMLImageElement) => (await pasted.decode(), pasted.naturalWidth));
        if (width === 0) throw new Error('The preview does not show the pasted image.');
        if (!readReport(devaim, FEATURE_ISSUE.title).includes('(functional-review/Pasted-image.png)')) {
          throw new Error('The report does not link the pasted image.');
        }
      },
    },
    {
      name: 'The review sessions are told never to post',
      steps: 'Click **Run** on **Functional review** and read the prompt that the session starts with.',
      expected: `The prompt says "${NEVER_POST}" and "${SCREENSHOT_INSTRUCTION}". Only the button publishes.`,
      isIssueTest: true,
      async run({ devaim }) {
        await findReviewRow(devaim, 'Functional review')
          .getByRole('button', { name: /^Run(:|$)/ })
          .click();
        await devaim.page.waitForFunction(
          (expected) =>
            (document.querySelector('.project-workspace:not([hidden]) .review-viewer .xterm-rows')?.textContent ?? '')
              .replace(/\s/g, '')
              .includes(expected),
          removeSpaces(SCREENSHOT_INSTRUCTION),
        );
        const prompt = removeSpaces((await findViewer(devaim).locator('.xterm-rows').textContent()) ?? '');
        if (!prompt.includes(removeSpaces(NEVER_POST))) throw new Error('The prompt does not forbid posting.');
      },
    },
    {
      name: 'Publishing is not offered for a Trello card',
      steps: 'Create a feature project from the Trello card `Rem1`. The functional review writes the same report. Open its report.',
      expected: 'The report shows with **Edit**, and no **Publish on the issue**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        const dialog = devaim.page.getByRole('dialog');
        await dialog.getByLabel('GitHub issue or Trello card').fill(TRELLO_CARD.url);
        await dialog.getByRole('button', { name: 'Fetch' }).click();
        await dialog.locator('.issue-preview-title', { hasText: TRELLO_CARD.title }).waitFor();
        await dialog.getByText('Feature implementation', { exact: true }).click();
        await dialog.getByRole('button', { name: 'Create project' }).click();
        await dialog.waitFor({ state: 'detached' });
        writeReport(devaim, TRELLO_CARD.title, fs.readFileSync(findScreenshotPath(devaim, FEATURE_ISSUE.title)));
        await openFunctionalReviewReport(devaim);
        const viewer = findViewer(devaim);
        await viewer.getByRole('heading', { name: 'Functional review of #103', level: 1 }).waitFor();
        await viewer.getByRole('button', { name: 'Edit', exact: true }).waitFor();
        const publishCount = await viewer.getByRole('button', { name: /^(Publish on the issue|Update the comment)$/ }).count();
        if (publishCount > 0) throw new Error('A Trello project offers to publish.');
        await capture('9-trello-card', viewer.locator('.panel-toolbar').first());
      },
    },
    {
      name: 'Publishing is not offered for a project without an issue',
      steps: `Create a project from the title \`${SPIKE_TITLE}\`.`,
      expected: 'A project without an issue is a free project: it has no **Review** tab, so nothing to publish.',
      isIssueTest: true,
      async run({ devaim }) {
        await startNewProject(devaim);
        await createProjectFromTitle(devaim, { title: SPIKE_TITLE });
        const tabList = devaim.page.getByRole('tablist', { name: 'Documents' });
        await tabList.getByRole('tab', { name: 'Git tree' }).waitFor();
        const tabs = (await tabList.getByRole('tab').allInnerTexts()).join(', ');
        if (tabs !== 'Changes, Git tree') throw new Error(`The tabs are ${tabs}.`);
      },
    },
  ],
};

async function openPublishedReport(devaim: DevaimSession): Promise<void> {
  await findSidebarProject(devaim, FEATURE_ISSUE.title).click();
  await openFunctionalReviewReport(devaim);
  await findViewer(devaim).getByRole('link', { name: 'Open the comment on GitHub' }).waitFor();
  await findViewer(devaim)
    .getByRole('img', { name: 'The Issue tab of the project' })
    .evaluate((image: HTMLImageElement) => image.decode());
}

async function openFunctionalReviewReport(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Review' }).click();
  await findReviewRow(devaim, 'Functional review')
    .getByRole('button', { name: /^Report(:|$)/ })
    .click();
}

function findViewer({ page }: DevaimSession) {
  return page.locator('.project-workspace:not([hidden]) .review-viewer');
}

function findReviewRow({ page }: DevaimSession, label: string) {
  return page.locator('.review-row', { has: page.getByRole('heading', { name: label }) });
}

function writeReport(devaim: DevaimSession, projectTitle: string, screenshot: Buffer): void {
  const screenshotPath = findScreenshotPath(devaim, projectTitle);
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
  fs.writeFileSync(screenshotPath, screenshot);
  fs.writeFileSync(path.join(findReviewsPath(devaim, projectTitle), 'functional-review.md'), REPORT);
}

function readReport(devaim: DevaimSession, projectTitle: string): string {
  return fs.readFileSync(path.join(findReviewsPath(devaim, projectTitle), 'functional-review.md'), 'utf8');
}

function findScreenshotPath(devaim: DevaimSession, projectTitle: string): string {
  return path.join(findReviewsPath(devaim, projectTitle), SCREENSHOT_PATH);
}

function findReviewsPath(devaim: DevaimSession, projectTitle: string): string {
  return path.join(devaim.fetchProjectByTitle(projectTitle).worktreePath, '.devaim', 'reviews');
}

async function setFakeGhVariable(devaim: DevaimSession, name: string, value: string | null): Promise<void> {
  await devaim.app.evaluate(
    (_electron, variable) => {
      if (variable.value === null) delete process.env[variable.name];
      else process.env[variable.name] = variable.value;
    },
    { name, value },
  );
}

async function waitForRecordedCall(devaim: DevaimSession, fromIndex: number, method: string): Promise<void> {
  for (let attempt = 0; attempt < RECORD_POLL_ATTEMPTS; attempt += 1) {
    if (
      devaim
        .listRecordedGhCalls()
        .slice(fromIndex)
        .some(({ args }) => args[2] === method)
    )
      return;
    await devaim.page.waitForTimeout(RECORD_POLL_MS);
  }
  throw new Error(`gh received no ${method}.`);
}

function removeSpaces(text: string): string {
  return text.replace(/\s/g, '');
}
