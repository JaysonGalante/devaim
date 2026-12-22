import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import type { TaskRunStatus } from '#shared/contract';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import type { ReviewScenario } from '../review-kit.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_BACKGROUND = 'rgb(30, 31, 34)';

export const scenario: ReviewScenario = {
  issue: 10,
  title: 'Paused task cards fall below the WCAG AA contrast',
  setup: [
    'devaim starts on demo data with three scheduled tasks: one active, and two paused whose last run succeeded or failed, so both last run pill tones are checked.',
    'The tasks never run during the review: the paused ones are off, and the active one is due next week.',
  ],
  notes: [],
  launch: {
    userDataFiles: {
      'scheduled-tasks.json': [
        buildTask({ id: 'weekly-digest', name: 'Weekly digest', isEnabled: true, lastRunStatus: 'succeeded' }),
        buildTask({ id: 'monday-release', name: 'Monday release', isEnabled: false, lastRunStatus: 'succeeded' }),
        buildTask({ id: 'nightly-triage', name: 'Nightly triage', isEnabled: false, lastRunStatus: 'failed' }),
      ],
    },
  },
  accessibility: { label: 'Scheduled tasks, with two paused tasks', open: openScheduledTasks, selector: '.task-list' },
  cases: [
    {
      name: 'A paused task reads as paused at a glance',
      steps: 'Open **Scheduled tasks**.',
      expected:
        'Each paused card has the **Paused** pill and a dashed border on the page background. The active card keeps its solid border.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openScheduledTasks(devaim);
        const cardLooks = await devaim.page.locator('.task-card').evaluateAll((cards) =>
          cards.map((card) => {
            const style = getComputedStyle(card);
            const isPausedPillShown = card.querySelector('.card-title .pill') !== null;
            const name = card.querySelector('.card-title')?.textContent.replace(/Paused$/, '');
            return `${name}: ${style.borderTopStyle}, ${style.backgroundColor}, pill ${isPausedPillShown}`;
          }),
        );
        const expectedLooks = [
          'Weekly digest: solid, rgb(38, 40, 44), pill false',
          `Monday release: dashed, ${PAGE_BACKGROUND}, pill true`,
          `Nightly triage: dashed, ${PAGE_BACKGROUND}, pill true`,
        ];
        if (cardLooks.join('|') !== expectedLooks.join('|')) throw new Error(`The cards look like ${cardLooks.join('; ')}.`);
        await capture('1-paused-and-active-tasks', devaim.page.locator('.task-list'));
      },
    },
    {
      name: 'A paused card is not faded',
      steps: 'Read the opacity of the paused cards.',
      expected: 'Both paused cards are fully opaque, so their text and pills keep their contrast.',
      isIssueTest: true,
      async run({ devaim }) {
        const opacities = await devaim.page
          .locator('.task-card.is-paused')
          .evaluateAll((cards) => cards.map((card) => getComputedStyle(card).opacity));
        if (opacities.join('|') !== '1|1') throw new Error(`The paused cards have the opacity ${opacities.join(', ')}.`);
      },
    },
    {
      name: 'A paused task can be resumed, then paused again',
      steps: 'Click **Resume** on **Monday release**, then **Pause**.',
      expected: 'The card loses the dashed border and the **Paused** pill, then gets them back.',
      async run({ devaim }) {
        const card = devaim.page.locator('.task-card', { hasText: 'Monday release' });
        await card.getByRole('button', { name: 'Resume', exact: true }).click();
        await card.getByRole('button', { name: 'Pause', exact: true }).waitFor();
        if ((await readBorderStyle(card)) !== 'solid') throw new Error('The resumed card keeps the dashed border.');
        await card.getByRole('button', { name: 'Pause', exact: true }).click();
        await card.getByText('Paused', { exact: true }).waitFor();
        if ((await readBorderStyle(card)) !== 'dashed') throw new Error('The paused card has no dashed border.');
      },
    },
  ],
};

async function openScheduledTasks(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Scheduled tasks', exact: true }).click();
  await devaim.page.locator('.task-card', { hasText: 'Nightly triage' }).waitFor();
}

async function readBorderStyle(card: ReturnType<DevaimSession['page']['locator']>): Promise<string> {
  return card.evaluate((element) => getComputedStyle(element).borderTopStyle);
}

function buildTask({ id, name, isEnabled, lastRunStatus }: { id: string; name: string; isEnabled: boolean; lastRunStatus: TaskRunStatus }) {
  const startedAt = new Date(Date.now() - DAY_MS).toISOString();
  return generateScheduledTask({
    id,
    name,
    isEnabled,
    schedule: { kind: 'once', at: new Date(Date.now() + 7 * DAY_MS).toISOString() },
    createdAt: startedAt,
    lastScheduledFor: startedAt,
    lastRun: { status: lastRunStatus, startedAt, finishedAt: startedAt, exitCode: lastRunStatus === 'succeeded' ? 0 : 1 },
  });
}
