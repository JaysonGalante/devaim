import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { type DevaimSession, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';
import { answerMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';

const DRI_ISSUE = { number: 102, title: 'Weekly reminders by team lead' };
const REMINDERS_LINK = 'https://www.figma.com/design/FigKey1/Reminders';
const EMAILS_LINK = 'https://www.figma.com/design/FigKey2/Emails';
const ONE_FILE = `# Issue\n\nThe mockups: ${REMINDERS_LINK}\n`;
const TWO_FILES = `${ONE_FILE}\nThe emails: ${EMAILS_LINK}\n`;
const IMAGE = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"/>';

describe('mockups of a DRI project', () => {
  it('shows the frames of the Figma file one by one, with the buttons, the list and the arrow keys', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openMockups(devaim, ONE_FILE);
    const tab = findTab(devaim);

    const first = await describeMockup(devaim);
    await tab.getByRole('button', { name: 'Next mockup' }).click();
    const afterButton = await describeMockup(devaim);
    await devaim.page.keyboard.press('ArrowRight');
    const afterArrow = await describeMockup(devaim);
    await tab.getByRole('button', { name: 'Send a reminder', exact: true }).click();
    const afterChoice = await describeMockup(devaim);

    assert.deepEqual(
      { first, afterButton, afterArrow, afterChoice },
      {
        first: { name: 'Team list', position: '1 / 3', previous: false, next: true },
        afterButton: { name: 'Send a reminder', position: '2 / 3', previous: true, next: true },
        afterArrow: { name: 'Reminder email', position: '3 / 3', previous: true, next: false },
        afterChoice: { name: 'Send a reminder', position: '2 / 3', previous: true, next: true },
      },
    );
  });

  it('opens the frame on screen in Figma', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openMockups(devaim, ONE_FILE);

    await findTab(devaim).getByRole('button', { name: 'Open in Figma' }).click();

    assert.deepEqual(await listOpenedUrls(devaim.app), ['https://www.figma.com/design/FigKey1/?node-id=1-1']);
  });

  it('rings the mockup reached with the keyboard', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openMockups(devaim, ONE_FILE);
    const tab = findTab(devaim);
    await tab.getByRole('navigation', { name: 'Mockup pages' }).getByRole('button').last().focus();

    await devaim.page.keyboard.press('Tab');

    const ring = await tab
      .getByRole('region', { name: 'Mockups', exact: true })
      .evaluate((stage) => ({ isFocused: stage === document.activeElement, style: getComputedStyle(stage).outlineStyle }));
    assert.deepEqual(ring, { isFocused: true, style: 'solid' });
  });

  it('says how to add a mockup when nothing links to Figma', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await openMockups(devaim, '# Issue\n');

    await findTab(devaim).getByText('No Figma link in the issue or the Confluence pages.').waitFor();
  });

  it('says why Figma cannot give the mockups', async () => {
    const devaim = await launchDevaim({ environment: { FIGMA_TOKEN: 'expired' } });
    after(() => devaim.close());

    await openMockups(devaim, ONE_FILE);

    await findTab(devaim)
      .getByRole('alert')
      .getByText(/^Figma answered 403/)
      .waitFor();
  });

  it('shows the next mockup with an arrow key as soon as the tab opens', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openMockups(devaim, ONE_FILE);
    await findMockup(devaim, 'Team list').waitFor();

    await devaim.page.keyboard.press('ArrowRight');

    await findMockup(devaim, 'Send a reminder').waitFor();
  });

  it('keeps the file and the mockup on screen when the user refreshes', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openMockups(devaim, TWO_FILES);
    const tab = findTab(devaim);
    await tab.getByRole('combobox', { name: 'Figma file' }).selectOption('FigKey2');
    await tab.getByRole('button', { name: 'Send a reminder', exact: true }).click();
    const refreshed = {
      fileName: 'Emails, version 2',
      frames: [describeFrame('1:1', 'Team list'), describeFrame('1:2', 'Send a reminder')],
    };
    await answerMainProcessCalls(devaim.app, 'fetchFigmaMockups', [{ value: refreshed }]);

    await tab.getByRole('button', { name: 'Refresh' }).click();

    await tab.getByText('Emails, version 2').waitFor();
    assert.deepEqual(
      { file: await readChosenFile(tab), mockup: await describeMockup(devaim) },
      { file: 'FigKey2', mockup: { name: 'Send a reminder', position: '2 / 2', previous: true, next: false } },
    );
  });

  it('shows no mockup of another file when Figma cannot give the file chosen', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openMockups(devaim, TWO_FILES);
    const tab = findTab(devaim);
    await findMockup(devaim, 'Team list').waitFor();
    await answerMainProcessCalls(devaim.app, 'fetchFigmaMockups', [{ error: 'Figma is slow today' }]);

    await tab.getByRole('combobox', { name: 'Figma file' }).selectOption('FigKey2');
    await tab.getByRole('alert').getByText('Figma is slow today').waitFor();
    await tab.getByRole('region', { name: 'Mockups', exact: true }).focus();
    await devaim.page.keyboard.press('ArrowRight');

    assert.deepEqual(
      { positions: await tab.getByText(/^\d+ \/ \d+$/).count(), mockups: await tab.getByRole('img').count() },
      { positions: 0, mockups: 0 },
    );
  });

  it('says why the Figma links of the project cannot be read', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createDriProject(devaim);
    await answerMainProcessCalls(devaim.app, 'listFigmaLinks', [{ error: 'The issue cannot be read' }]);

    await devaim.page.getByRole('tab', { name: 'Mockups' }).click();

    await findTab(devaim).getByRole('alert').getByText('The issue cannot be read').waitFor();
  });

  it('shows the mockups as soon as the project links to Figma', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openMockups(devaim, '# Issue\n');
    await findTab(devaim).getByText('No Figma link in the issue or the Confluence pages.').waitFor();

    writeIssue(devaim, ONE_FILE);

    await findMockup(devaim, 'Team list').waitFor();
  });

  it('scrolls a mockup in its actual size with the keyboard', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openMockups(devaim, ONE_FILE);
    await findTab(devaim).getByRole('button', { name: 'Actual size' }).focus();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.keyboard.press('Tab');
    await devaim.page.keyboard.press('Tab');

    await devaim.page.keyboard.press('ArrowDown');

    const scroller = await findMockup(devaim, 'Team list').locator('..').elementHandle();
    await devaim.page.waitForFunction((element) => element.scrollTop > 0, scroller);
  });
});

async function createDriProject(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: DRI_ISSUE.title, typeLabel: 'domain.projectTypes.dri.label' });
}

async function openMockups(devaim: DevaimSession, issue: string): Promise<void> {
  await createDriProject(devaim);
  writeIssue(devaim, issue);
  await devaim.page.getByRole('tab', { name: 'Mockups' }).click();
}

function writeIssue(devaim: DevaimSession, issue: string): void {
  fs.writeFileSync(path.join(devaim.fetchProject(DRI_ISSUE.number).worktreePath, '.devaim', 'issue.md'), issue);
}

function findTab(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('tabpanel', { name: 'Mockups' });
}

// The image of a frame on the stage: those of the list have no name.
function findMockup(devaim: DevaimSession, name: string): Locator {
  return findTab(devaim).getByRole('img', { name, exact: true });
}

async function describeMockup(devaim: DevaimSession) {
  const tab = findTab(devaim);
  return {
    name: await tab.getByRole('img').getAttribute('alt'),
    position: await tab.getByText(/^\d+ \/ \d+$/).textContent(),
    previous: await tab.getByRole('button', { name: 'Previous mockup' }).isEnabled(),
    next: await tab.getByRole('button', { name: 'Next mockup' }).isEnabled(),
  };
}

function describeFrame(id: string, name: string) {
  return { id, name, pageName: 'Emails', width: 1440, height: 900, imageUrl: IMAGE, url: 'https://www.figma.com/design/FigKey2' };
}

function readChosenFile(tab: Locator): Promise<string | undefined> {
  return tab.getByRole('combobox', { name: 'Figma file' }).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.label);
}
