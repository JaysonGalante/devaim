import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from '#e2e-support/project-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const BUG_ISSUE_TITLE = 'CSV invite ignores the new users limit';

export const scenario: ReviewScenario = {
  issue: 11,
  title: 'Use import aliases instead of long relative paths',
  setup: [
    'devaim starts on demo data, from the build of this commit.',
    'The change only rewrites imports, so each case checks a part of the app that loads code or files through the new aliases.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'Help → Getting started', open: openGettingStarted, selector: '.island-view:not([hidden]) .settings-view' },
  cases: [
    {
      name: 'The app opens on the projects',
      steps: 'Start devaim.',
      expected: 'The sidebar lists the projects, with the bell, **Scheduled tasks**, **Settings** and **Help**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('navigation', { name: 'Projects' }).waitFor();
        for (const label of ['Scheduled tasks', 'Settings', 'Help'])
          await devaim.page.getByRole('button', { name: label, exact: true }).waitFor();
        await devaim.page.getByRole('button', { name: 'Notifications', exact: true }).waitFor();
        await capture('1-app-opens');
      },
    },
    {
      name: 'The help pages and their screenshots load',
      steps: 'Open **Help → Getting started**, then **Notifications**.',
      expected: 'Each page shows its text and its screenshots.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openGettingStarted(devaim);
        await expectImagesLoaded(devaim);
        await capture('2-help-getting-started');
        await devaim.page.getByRole('navigation', { name: 'Help pages' }).getByRole('button', { name: 'Notifications' }).click();
        await devaim.page.getByRole('heading', { name: 'Notifications', level: 1 }).waitFor();
        await expectImagesLoaded(devaim);
      },
    },
    {
      name: 'A bug investigation opens on its dashboard',
      steps: 'Create a bug investigation from the issue #101.',
      expected: 'The project opens on its dashboard.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE_TITLE, typeLabel: 'domain.projectTypes.bug.label' });
        await devaim.page.getByRole('tab', { name: 'Dashboard' }).waitFor();
        await capture('3-bug-dashboard');
      },
    },
    {
      name: 'The settings load their data from the main process',
      steps: 'Open **Settings → Model providers**.',
      expected: 'The provider cards are listed, Vertex AI first.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
        await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();
        await devaim.page.locator('.provider-card').first().waitFor();
        const firstTitle = await devaim.page.locator('.settings-section:visible .card .card-title').first().innerText();
        if (firstTitle !== 'Vertex AI') throw new Error(`The first provider is ${firstTitle}.`);
      },
    },
  ],
};

async function openGettingStarted(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Help', exact: true }).click();
  await devaim.page.getByRole('navigation', { name: 'Help pages' }).getByRole('button', { name: 'Getting started' }).click();
  await devaim.page.getByRole('heading', { name: 'Getting started', level: 1 }).waitFor();
}

async function expectImagesLoaded(devaim: DevaimSession): Promise<void> {
  await devaim.page.waitForFunction(() => {
    const images = [...document.querySelectorAll<HTMLImageElement>('main img')].filter((image) => image.offsetParent !== null);
    return images.length > 0 && images.every((image) => image.complete && image.naturalWidth > 0);
  });
}
