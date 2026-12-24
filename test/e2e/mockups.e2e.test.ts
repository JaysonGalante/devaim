import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { type DevaimSession, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';

const DRI_ISSUE = { number: 102, title: 'Weekly reminders by team lead' };
const REMINDERS_LINK = 'https://www.figma.com/design/FigKey1/Reminders';
const ONE_FILE = `# Issue\n\nThe mockups: ${REMINDERS_LINK}\n`;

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

async function describeMockup(devaim: DevaimSession) {
  const tab = findTab(devaim);
  return {
    name: await tab.getByRole('img').getAttribute('alt'),
    position: await tab.getByText(/^\d+ \/ \d+$/).textContent(),
    previous: await tab.getByRole('button', { name: 'Previous mockup' }).isEnabled(),
    next: await tab.getByRole('button', { name: 'Next mockup' }).isEnabled(),
  };
}
